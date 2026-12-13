import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import type { ScanMode } from "../../contracts/tailor.js";
import type { ScanAnalysis } from "../../contracts/account.js";
import { HttpError, type ApiResponse } from "../api.js";
import { readGuestId, type GuestQuota } from "../guest.js";
import { guestOwner, type ScanRegistry } from "../scan-registry.js";
import { parseResumeDocument } from "../services/parser.service.js";
import { createRagAnalyzer } from "../services/rag.service.js";
import { requireCredit } from "../services/scan-persistence.js";

type Progress = "extracting" | "embedding" | "scoring";
const streamType = "application/x-ndjson";
const maxPdfBytes = 5 * 1024 * 1024;
const maxJdCharacters = 20_000;

const receiveResume = multer({
  storage: multer.memoryStorage(),
  fileFilter(_request, file, callback) {
    if (file.mimetype !== "application/pdf") {
      callback(new HttpError(415, "Upload a resume with the application/pdf MIME type."));
    } else {
      callback(null, true);
    }
  },
  limits: { fileSize: maxPdfBytes + 1, files: 1, fields: 4, parts: 6, fieldSize: maxJdCharacters * 4 },
}).single("resume");

export function createAnalyzeRouter(quota: GuestQuota, scans: ScanRegistry, geminiApiKey: string | undefined, bypass: boolean) {
  const router = Router();
  const analyze = createRagAnalyzer(geminiApiKey);
  const requests = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_request, _response, next) => {
      next(new HttpError(429, "Too many analysis requests. Try again later."));
    },
  });

  router.post("/", requests, (request, response, next) => {
    if (!request.is("multipart/form-data")) {
      next(new HttpError(415, "Send the resume as multipart/form-data."));
      return;
    }

    receiveResume(request, response, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const limit = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FIELD_VALUE";
        next(new HttpError(limit ? 413 : 400, error.code === "LIMIT_FILE_SIZE"
          ? "The resume PDF exceeds 5 MB."
          : limit ? "A multipart field is too large." : "Send one resume PDF with the mode and any applicable text fields."));
      } else if (error instanceof HttpError) {
        next(error);
      } else if (error) {
        next(new HttpError(400, "The multipart upload could not be read."));
      } else {
        next();
      }
    });
  }, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    const { body, file } = request;
    if (!request.user && request.get("Authorization") && (!body || typeof body !== "object" || !("guestId" in body))) {
      throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    }
    const owner = request.user ? { userId: request.user.id } : guestOwner(readGuestId(body), request.ip);
    const requested = body && typeof body === "object" && "mode" in body ? body.mode : undefined;
    if (requested !== undefined && requested !== "job_match" && requested !== "general") {
      throw new HttpError(400, "Choose job_match or general as the scan mode.");
    }
    const mode: ScanMode = requested ?? "job_match";
    const jdText = mode === "job_match" && body && typeof body === "object" && "jdText" in body && typeof body.jdText === "string"
      ? body.jdText.trim() : "";
    if (mode === "job_match" && (jdText.length < 50 || jdText.length > maxJdCharacters)) {
      throw new HttpError(400, "Enter a job description between 50 and 20,000 characters.");
    }
    if (!file?.size) throw new HttpError(400, "Upload a non-empty PDF in the resume field.");
    if (file.size > maxPdfBytes) throw new HttpError(413, "The resume PDF exceeds 5 MB.");

    const companyOrTag = body && typeof body === "object" && "companyOrTag" in body && typeof body.companyOrTag === "string"
      ? body.companyOrTag.trim() : "";
    if (companyOrTag.length > 120) throw new HttpError(400, "Company or tag must be 120 characters or fewer.");
    if ("userId" in owner) await requireCredit(owner.userId, bypass);
    const finish = "guestId" in owner ? quota.reserveAnalysis(owner.guestId, request.ip) : undefined;
    const stream = request.accepts(["application/json", streamType]) === streamType;
    const controller = new AbortController();
    const onClose = () => controller.abort();
    response.once("close", onClose);
    let completedScan: string | undefined;

    function progress(stage: Progress) {
      if (stream && !response.destroyed) response.write(JSON.stringify({ type: "progress", stage }) + "\n");
    }

    try {
      response.set("Cache-Control", "no-store");
      if (stream) response.type(streamType).set("X-Accel-Buffering", "no");
      progress("extracting");
      const parsed = await parseResumeDocument(file.buffer, geminiApiKey, controller.signal);
      const chunks = parsed.chunks;
      controller.signal.throwIfAborted();
      progress("embedding");
      const result = await analyze(jdText, chunks, () => progress("scoring"), controller.signal, mode, parsed.parsedResume);
      controller.signal.throwIfAborted();
      if (response.destroyed) return;

      const scanId = randomUUID();
      const analysis = { scanId, mode, chunks, ...(parsed.parsedResume ? { parsedResume: parsed.parsedResume } : {}), ...result };
      scans.record(analysis, owner, jdText, companyOrTag);
      const output: ApiResponse<ScanAnalysis> = {
        success: true,
        message: "Resume analysis complete.",
        data: analysis,
      };
      if (stream) response.end(JSON.stringify(output) + "\n");
      else response.json(output);
      completedScan = scanId;
    } catch (error) {
      if (response.destroyed || controller.signal.aborted) return;
      if (!stream || !response.headersSent) throw error;
      if (!(error instanceof HttpError)) console.error("Analysis failed unexpectedly.");
      const output: ApiResponse = {
        success: false,
        message: error instanceof HttpError ? error.message : "An unexpected error occurred.",
        code: error instanceof HttpError ? error.code : undefined,
      };
      response.end(JSON.stringify(output) + "\n");
    } finally {
      response.off("close", onClose);
      finish?.(completedScan);
    }
  });

  return router;
}
