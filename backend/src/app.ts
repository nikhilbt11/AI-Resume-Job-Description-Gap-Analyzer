import cors from "cors";
import express from "express";
import helmet from "helmet";
import { handleError, HttpError, type ApiResponse } from "./api.js";
import { createGuestQuota, createGuestRouter } from "./guest.js";
import { createAnalyzeRouter } from "./routes/analyze.route.js";
import { createTailorRouter } from "./routes/tailor.route.js";
import { createScanRegistry } from "./scan-registry.js";

type Health = { status: "ok"; uptime: number; timestamp: string };

export function createApp(frontendUrl: string, options: { geminiApiKey?: string; bypassGuestLimit?: boolean } = {}) {
  const app = express();
  const guestQuota = createGuestQuota(options.bypassGuestLimit === true);
  const scans = createScanRegistry();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: frontendUrl }));
  app.use("/api/tailor", createTailorRouter(scans, options.geminiApiKey));
  app.use(express.json({ limit: "8kb" }));

  app.get("/api/health", (_request, response) => {
    response.set("Cache-Control", "no-store").json({
      success: true,
      message: "API is healthy.",
      data: { status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() },
    } satisfies ApiResponse<Health>);
  });

  app.use("/api/guest", createGuestRouter(guestQuota));
  app.use("/api/analyze", createAnalyzeRouter(guestQuota, scans, options.geminiApiKey));
  app.use((_request, _response, next) => next(new HttpError(404, "Endpoint not found.")));
  app.use(handleError);
  return app;
}
