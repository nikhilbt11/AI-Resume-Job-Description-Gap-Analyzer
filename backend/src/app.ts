import cors from "cors";
import express from "express";
import helmet from "helmet";
import { handleError, HttpError, type ApiResponse } from "./api";
import { createGuestRouter } from "./guest";

type Health = { status: "ok"; uptime: number; timestamp: string };

export function createApp(frontendUrl: string) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: frontendUrl }));
  app.use(express.json({ limit: "8kb" }));

  app.get("/api/health", (_request, response) => {
    response.set("Cache-Control", "no-store").json({
      success: true,
      message: "API is healthy.",
      data: { status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() },
    } satisfies ApiResponse<Health>);
  });

  app.use("/api/guest", createGuestRouter());
  app.use((_request, _response, next) => next(new HttpError(404, "Endpoint not found.")));
  app.use(handleError);
  return app;
}
