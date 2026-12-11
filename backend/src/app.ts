import cors from "cors";
import express from "express";
import helmet from "helmet";
import { handleError, HttpError, type ApiResponse } from "./api.js";
import { createGuestQuota, createGuestRouter } from "./guest.js";
import { createAnalyzeRouter } from "./routes/analyze.route.js";
import { createAuthRouter } from "./routes/auth.route.js";
import { createExportRouter } from "./routes/export.route.js";
import { createScansRouter } from "./routes/scans.route.js";
import { createTailorRouter } from "./routes/tailor.route.js";
import { createAuth } from "./middleware/auth.middleware.js";
import { createScanRegistry } from "./scan-registry.js";

type Health = { status: "ok"; uptime: number; timestamp: string };

export function createApp(frontendUrl: string, options: { geminiApiKey?: string; jwtSecret?: string; bypassGuestLimit?: boolean } = {}) {
  const app = express();
  const bypass = options.bypassGuestLimit === true;
  const guestQuota = createGuestQuota(bypass);
  const auth = createAuth(options.jwtSecret);
  const scans = createScanRegistry();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: frontendUrl }));
  app.use(auth.optionalAuthMiddleware);
  app.use("/api/tailor", createTailorRouter(scans, guestQuota, options.geminiApiKey, bypass));
  app.use("/api/export", createExportRouter());
  app.use("/api/scans", createScansRouter(auth));
  app.use(express.json({ limit: "8kb" }));
  app.use("/api/auth", createAuthRouter(auth, bypass));

  app.get("/api/health", (_request, response) => {
    response.set("Cache-Control", "no-store").json({
      success: true,
      message: "API is healthy.",
      data: { status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() },
    } satisfies ApiResponse<Health>);
  });

  app.use("/api/guest", createGuestRouter(guestQuota));
  app.use("/api/analyze", createAnalyzeRouter(guestQuota, scans, options.geminiApiKey, bypass));
  app.use((_request, _response, next) => next(new HttpError(404, "Endpoint not found.")));
  app.use(handleError);
  return app;
}
