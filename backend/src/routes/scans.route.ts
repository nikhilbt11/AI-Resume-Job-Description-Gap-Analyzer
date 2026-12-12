import { json, Router } from "express";
import type { Request } from "express";
import type { ReviewDecision, SavedReview, SavedScan, ScanListItem } from "../../contracts/account.js";
import type { TailoredResumeResult } from "../../contracts/tailor.js";
import { HttpError, type ApiResponse } from "../api.js";
import type { Auth } from "../middleware/auth.middleware.js";
import { Scan, type ScanData } from "../models/scan.model.js";
import { reconcileScans } from "../services/scan-persistence.js";
import { validateResume } from "../services/resume-request.js";

function validId(id: string) {
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new HttpError(404, "Saved scan not found.");
  return id;
}

function listItem(scan: Pick<ScanData, "roleTitle" | "companyOrTag" | "baselineScore" | "projectedScore" | "createdAt" | "analysis"> & { _id: { toString(): string } }): ScanListItem {
  return {
    id: scan._id.toString(), roleTitle: scan.roleTitle, companyOrTag: scan.companyOrTag,
    mode: scan.analysis?.mode ?? "job_match",
    baselineScore: scan.baselineScore, projectedScore: scan.projectedScore, createdAt: scan.createdAt.toISOString(),
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function savedReview(value: unknown, tailored: TailoredResumeResult): SavedReview {
  if (!object(value) || !object(value.decisions) || !Array.isArray(value.selectedSkills)) {
    throw new HttpError(400, "Provide resume decisions and selected skills.");
  }
  const ids = new Set([tailored.summary, ...tailored.experience.flatMap(({ bullets }) => bullets),
    ...tailored.projects.flatMap(({ bullets }) => bullets)].filter((item) => item.source).map((item) => item.id));
  const decisions: Record<string, ReviewDecision> = {};
  for (const [id, decision] of Object.entries(value.decisions)) {
    if (!ids.has(id) || !object(decision) || (decision.mode !== "accept" && decision.mode !== "original" && decision.mode !== "edit") ||
        (decision.text !== undefined && (typeof decision.text !== "string" || decision.text.length > 10_000))) {
      throw new HttpError(400, "A review decision does not match this resume.");
    }
    decisions[id] = { mode: decision.mode, ...(typeof decision.text === "string" ? { text: decision.text } : {}) };
  }
  const suggested = new Set(tailored.skills.suggestedAdditions);
  const selected = value.selectedSkills.filter((skill: unknown): skill is string => typeof skill === "string" && suggested.has(skill));
  if (selected.length !== value.selectedSkills.length) throw new HttpError(400, "A selected skill does not match this resume.");
  return { decisions, selectedSkills: [...new Set(selected)] };
}

export function createScansRouter(auth: Auth) {
  const router = Router();
  router.use(auth.requireAuthMiddleware, (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.get("/", async (request, response) => {
    const userId = request.user!.id;
    await reconcileScans(userId);
    const scans = await Scan.find({ userId, state: "complete" })
      .select("roleTitle companyOrTag baselineScore projectedScore createdAt analysis.mode").sort({ createdAt: -1, _id: -1 }).lean();
    response.json({ success: true, message: "Scans loaded.", data: scans.map(listItem) } satisfies ApiResponse<ScanListItem[]>);
  });

  router.get("/:id", async (request, response) => {
    const userId = request.user!.id;
    const id = validId(request.params.id);
    await reconcileScans(userId);
    const scan = await Scan.findOne({ _id: id, userId, state: "complete" }).lean();
    if (!scan) throw new HttpError(404, "Saved scan not found.");
    const data: SavedScan = {
      ...listItem(scan), jdText: scan.jdText, analysis: scan.analysis, tailoredResult: scan.tailoredResult, review: scan.review, draft: scan.draft,
    };
    response.json({ success: true, message: "Scan loaded.", data } satisfies ApiResponse<SavedScan>);
  });

  router.patch("/:id", json({ limit: "512kb" }), async (request: Request<{ id: string }, unknown, unknown>, response) => {
    const userId = request.user!.id;
    const id = validId(request.params.id);
    if (!request.is("application/json")) throw new HttpError(415, "Send the resume draft as application/json.");
    const draft = request.body;
    validateResume(draft);
    await reconcileScans(userId);
    const updated = await Scan.updateOne({ _id: id, userId, state: "complete" }, { $set: { draft } });
    if (!updated.matchedCount) throw new HttpError(404, "Saved scan not found.");
    response.json({ success: true, message: "Resume draft saved.", data: null } satisfies ApiResponse<null>);
  });

  router.patch("/:id/review", json({ limit: "256kb" }), async (request: Request<{ id: string }, unknown, unknown>, response) => {
    const userId = request.user!.id;
    const filter = { _id: validId(request.params.id), userId, state: "complete" as const };
    await reconcileScans(userId);
    const scan = await Scan.findOne(filter).select("tailoredResult").lean();
    if (!scan) throw new HttpError(404, "Saved scan not found.");
    const review = savedReview(request.body, scan.tailoredResult);
    const updated = await Scan.updateOne(filter, { $set: { review } });
    if (!updated.matchedCount) throw new HttpError(404, "Saved scan not found.");
    response.json({ success: true, message: "Review saved.", data: null } satisfies ApiResponse<null>);
  });

  router.delete("/:id", async (request, response) => {
    const userId = request.user!.id;
    const id = validId(request.params.id);
    await reconcileScans(userId);
    const result = await Scan.deleteOne({ _id: id, userId, state: "complete" });
    if (!result.deletedCount) throw new HttpError(404, "Saved scan not found.");
    response.json({ success: true, message: "Saved scan deleted.", data: null } satisfies ApiResponse<null>);
  });
  return router;
}
