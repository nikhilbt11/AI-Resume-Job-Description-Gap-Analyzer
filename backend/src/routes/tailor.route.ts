import { json, Router } from "express";
import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import type { TailorCompletion } from "../../contracts/account.js";
import type { TailorRequest } from "../../contracts/tailor.js";
import { HttpError, type ApiResponse } from "../api.js";
import type { GuestQuota } from "../guest.js";
import type { ScanRegistry } from "../scan-registry.js";
import { createTailorService } from "../services/tailor.service.js";
import { replayScan, requireCredit, saveScan } from "../services/scan-persistence.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function records(value: unknown, max: number, valid: (item: Record<string, unknown>) => boolean) {
  return Array.isArray(value) && value.length <= max &&
    value.every((item: unknown) => isRecord(item) && valid(item));
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= max;
}

function requirements(value: unknown) {
  return Array.isArray(value) && value.length <= 12 && value.every((item: unknown) => text(item, 240));
}

function hasCanonicalResume(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value.contact) || typeof value.summary !== "string") return false;
  return ["skills", "experience", "projects", "education", "certifications", "achievements"]
    .every((key) => Array.isArray(value[key]));
}

function validate(body: unknown): asserts body is TailorRequest {
  if (!isRecord(body) || typeof body.scanId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.scanId)) {
    throw new HttpError(400, "scanId must be the UUID returned by analysis.");
  }
  if (body.mode !== undefined && body.mode !== "job_match" && body.mode !== "general") {
    throw new HttpError(400, "Choose job_match or general as the scan mode.");
  }
  const canonical = body.parsedResume !== undefined;
  if (canonical && !hasCanonicalResume(body.parsedResume)) {
    throw new HttpError(400, "parsedResume must contain the canonical resume sections.");
  }
  const maxChunkContent = canonical ? 40_000 : 850;
  if (!Array.isArray(body.chunks) || !body.chunks.length || !records(body.chunks, 64, ({ id, section, content }) =>
    text(id, 40) && text(section, 80) && text(content, maxChunkContent))) {
    throw new HttpError(400, "chunks must contain the original resume chunks with id, section and content.");
  }
  if (!isRecord(body.jdSummary) || !requirements(body.jdSummary.requiredSkills) || !requirements(body.jdSummary.preferredSkills) ||
      !requirements(body.jdSummary.domainKeywords) || !requirements(body.jdSummary.keyResponsibilities)) {
    throw new HttpError(400, "jdSummary must include requiredSkills, preferredSkills, keyResponsibilities and domainKeywords arrays.");
  }
  if (!records(body.missingKeywords, 48, ({ keyword, priority, coverage }) =>
    text(keyword, 240) && (priority === "High" || priority === "Nice to Have") && (coverage === "Missing" || coverage === "Weak"))) {
    throw new HttpError(400, "missingKeywords must be the original array of keyword, priority and coverage values.");
  }
  if (!records(body.matchedKeywords, 48, ({ keyword, chunkId, matchedSection, similarity, matchType }) =>
    text(keyword, 240) && text(chunkId, 40) && text(matchedSection, 80) && typeof similarity === "number" &&
    similarity >= -1 && similarity <= 1 && (matchType === "Exact" || matchType === "Equivalent" || matchType === "Semantic"))) {
    throw new HttpError(400, "matchedKeywords must be the original array of matched terms and their evidence.");
  }
}

export function createTailorRouter(scans: ScanRegistry, quota: GuestQuota, geminiApiKey: string | undefined, bypass: boolean) {
  const router = Router();
  const tailor = createTailorService(geminiApiKey);
  const requests = rateLimit({
    windowMs: 15 * 60_000,
    limit: 15,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, "Too many tailoring requests. Try again later.")),
  });

  router.post("/", requests, json({ limit: "512kb" }), async (
    request: Request<Record<string, never>, unknown, unknown>,
    response,
  ) => {
    if (!request.is("application/json")) throw new HttpError(415, "Send the tailoring request as application/json.");
    const { body } = request;
    validate(body);

    const userId = request.user?.id;
    if (!userId && request.get("Authorization")) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.set("Cache-Control", "no-store");
    if (userId) {
      const saved = await replayScan(userId, body);
      if (saved) {
        response.json({ success: true, message: "Saved resume loaded.", data: saved } satisfies ApiResponse<TailorCompletion>);
        return;
      }
      await requireCredit(userId, bypass);
    }
    const { baselineAudit, roleTitle, release, owner, account } = scans.reserve(body, userId, request.ip);
    const controller = new AbortController();
    const onClose = () => controller.abort();
    response.once("close", onClose);
    let finishGuest: ((completed: boolean) => void) | undefined;
    let completed = false;
    try {
      if ("guestId" in owner) finishGuest = quota.reserveTailor(owner.guestId, request.ip, body.scanId);
      const tailored = await tailor(body, baselineAudit, roleTitle, controller.signal);
      controller.signal.throwIfAborted();
      const { scanId, chunks, parsedResume, jdSummary, matchedKeywords, missingKeywords, mode } = body;
      const data = userId && account
        ? await saveScan(userId, {
          scanId, mode, chunks, parsedResume, jdSummary, matchedKeywords, missingKeywords, roleTitle, baselineScore: baselineAudit.totalScore, baselineAudit,
        }, account.jdText, account.companyOrTag, tailored, bypass)
        : tailored;
      completed = true;
      if (!response.destroyed) {
        response.set("Cache-Control", "no-store").json({
          success: true, message: "Tailored resume ready for review.", data,
        } satisfies ApiResponse<TailorCompletion>);
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      response.off("close", onClose);
      finishGuest?.(completed);
      release(completed);
    }
  });
  return router;
}
