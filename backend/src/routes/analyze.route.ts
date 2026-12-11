import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { HttpError, type ApiResponse } from "../api.js";
import { readGuestId, type GuestQuota } from "../guest.js";
import type { ScanRegistry } from "../scan-registry.js";
import { parseResume, type ResumeChunk } from "../services/parser.service.js";
import { createRagAnalyzer, type GapAnalysis } from "../services/rag.service.js";

type Analysis = GapAnalysis & { scanId: string; chunks: ResumeChunk[] };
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
  limits: { fileSize: maxPdfBytes + 1, files: 1, fields: 2, parts: 4, fieldSize: maxJdCharacters * 4 },
}).single("resume");

export function createAnalyzeRouter(quota: GuestQuota, scans: ScanRegistry, geminiApiKey: string | undefined) {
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
      next(new HttpError(415, "Send the resume and job description as multipart/form-data."));
      return;
    }

    receiveResume(request, response, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const limit = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FIELD_VALUE";
        next(new HttpError(limit ? 413 : 400, error.code === "LIMIT_FILE_SIZE"
          ? "The resume PDF exceeds 5 MB."
          : limit ? "A multipart field is too large." : "Send one resume PDF and the jdText and guestId fields."));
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
    const guestId = readGuestId(body);
    const jdText = body && typeof body === "object" && "jdText" in body && typeof body.jdText === "string"
      ? body.jdText.trim() : "";
    if (jdText.length < 50 || jdText.length > maxJdCharacters) {
      throw new HttpError(400, "Enter a job description between 50 and 20,000 characters.");
    }
    if (!file?.size) throw new HttpError(400, "Upload a non-empty PDF in the resume field.");
    if (file.size > maxPdfBytes) throw new HttpError(413, "The resume PDF exceeds 5 MB.");

    const finish = quota.reserve(guestId, request.ip);
    const stream = request.accepts(["application/json", streamType]) === streamType;
    const controller = new AbortController();
    const onClose = () => controller.abort();
    response.once("close", onClose);
    let completed = false;

    function progress(stage: Progress) {
      if (stream && !response.destroyed) response.write(JSON.stringify({ type: "progress", stage }) + "\n");
    }

    try {
      response.set("Cache-Control", "no-store");
      if (stream) response.type(streamType).set("X-Accel-Buffering", "no");
      progress("extracting");
      const chunks = await parseResume(file.buffer);
      controller.signal.throwIfAborted();
      progress("embedding");
      const result = await analyze(jdText, chunks, () => progress("scoring"), controller.signal);
      controller.signal.throwIfAborted();
      if (response.destroyed) return;

      const scanId = randomUUID();
      const { jdSummary, missingKeywords, matchedKeywords, baselineScore } = result;
      scans.record({ scanId, chunks, jdSummary, missingKeywords, matchedKeywords }, baselineScore);
      const output: ApiResponse<Analysis> = {
        success: true,
        message: "Resume analysis complete.",
        data: { scanId, chunks, ...result },
      };
      if (stream) response.end(JSON.stringify(output) + "\n");
      else response.json(output);
      completed = true;
    } catch (error) {
      if (response.destroyed || controller.signal.aborted) return;
      if (!stream || !response.headersSent) throw error;
      if (!(error instanceof HttpError)) console.error("Analysis failed unexpectedly.");
      const output: ApiResponse = {
        success: false,
        message: error instanceof HttpError ? error.message : "An unexpected error occurred.",
      };
      response.end(JSON.stringify(output) + "\n");
    } finally {
      response.off("close", onClose);
      finish(completed);
    }
  });

  return router;
}
