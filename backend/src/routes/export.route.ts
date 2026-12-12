import { json, Router } from "express";
import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import type { JdSummary } from "../../contracts/tailor.js";
import { HttpError } from "../api.js";
import { validateResume } from "../services/resume-request.js";
import { estimateResumePages, generateDocxBuffer, generatePdfBuffer, resumeDocumentChunks } from "../services/export.service.js";
import { computeAtsAudit } from "../services/ats-audit.js";
import { computeGeneralAudit } from "../services/general-ats.js";

function isJob(value: unknown): value is JdSummary {
  return !!value && typeof value === "object" &&
    ["requiredSkills", "preferredSkills", "domainKeywords", "keyResponsibilities"].every((key) => {
      const list = (value as Record<string, unknown>)[key];
      return Array.isArray(list) && list.length <= 12 &&
        list.every((item: unknown) => typeof item === "string" && item.length <= 240);
    });
}

const exporters = {
  pdf: { mime: "application/pdf", generate: generatePdfBuffer },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", generate: generateDocxBuffer },
};

export function createExportRouter() {
  const router = Router();
  router.post("/estimate", rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, "The resume estimate is temporarily rate limited.")) }),
  json({ limit: "512kb" }), async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    const body = request.body;
    if (!body || typeof body !== "object" || !("resume" in body) || !("jdSummary" in body) || !("roleTitle" in body) ||
        !isJob(body.jdSummary) || typeof body.roleTitle !== "string" || body.roleTitle.length > 160) {
      throw new HttpError(400, "Provide the resume and matching job requirements.");
    }
    const { resume, jdSummary, roleTitle } = body;
    validateResume(resume);
    const roleFit = "roleFit" in body ? body.roleFit : undefined;
    if (roleFit !== undefined && (typeof roleFit !== "number" || !Number.isFinite(roleFit) || roleFit < 0 || roleFit > 100)) {
      throw new HttpError(400, "Provide a Role Fit score between 0 and 100.");
    }
    const chunks = resumeDocumentChunks(resume);
    const hasWork = chunks.some(({ section }) => section === "Experience" || section === "Projects");
    const responsibilitySimilarities = jdSummary.keyResponsibilities.map(() => hasWork ? (roleFit ?? 0) / 100 : 0);
    const pages = await estimateResumePages(resume);
    const score = "mode" in body && body.mode === "general" ? computeGeneralAudit(chunks, jdSummary).totalScore
      : roleFit === undefined && hasWork && jdSummary.keyResponsibilities.length ? null
      : computeAtsAudit({ chunks, responsibilitySimilarities }, { ...jdSummary, targetRoleTitle: roleTitle }).totalScore;
    response.set("Cache-Control", "no-store").json({ success: true, message: "Resume estimate ready.", data: { pages, score } });
  });

  router.post("/:format", json({ limit: "512kb" }), async (
    request: Request<{ format: string }, unknown, unknown>, response,
  ) => {
    const { format } = request.params;
    if (format !== "pdf" && format !== "docx") throw new HttpError(404, "Export format not found.");
    if (!request.is("application/json")) throw new HttpError(415, "Send the finalized resume as application/json.");
    const resume = request.body;
    validateResume(resume);
    const { mime, generate } = exporters[format];
    const file = await generate(resume);
    response.set({
      "Content-Type": mime,
      "Content-Disposition": 'attachment; filename="Tailored_Resume.' + format + '"',
      "Cache-Control": "no-store",
    }).send(file);
  });
  return router;
}
