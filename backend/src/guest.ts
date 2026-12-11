import { Router } from "express";
import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, type ApiResponse } from "./api";

type GuestSession = { guestId: string; scansRemaining: 0 | 1 };
const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const eligibilityWindow = 24 * 60 * 60 * 1000;

export function createGuestRouter() {
  const router = Router();
  const slots = new Map<string, { guestId: string; expiresAt: number }>();
  let nextCleanup = 0;

  const sessionRequests = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_request, _response, next) => {
      next(new HttpError(429, "Too many guest session requests. Try again later."));
    },
  });

  router.post("/session", sessionRequests, (
    request: Request<Record<string, never>, ApiResponse<GuestSession>, unknown>,
    response: Response<ApiResponse<GuestSession>>,
  ) => {
    const body = request.body;
    if (!body || typeof body !== "object" || !("guestId" in body) ||
        typeof body.guestId !== "string" || !guestIdPattern.test(body.guestId)) {
      throw new HttpError(400, "guestId must be a version 4 UUID.");
    }
    if (!request.ip) {
      throw new HttpError(503, "Could not establish guest eligibility. Try again later.");
    }

    const guestId = body.guestId.toLowerCase();
    const ipKey = ipKeyGenerator(request.ip);
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [key, slot] of slots) {
        if (slot.expiresAt <= now) slots.delete(key);
      }
      nextCleanup = now + 60 * 1000;
    }

    let slot = slots.get(ipKey);
    if (!slot || slot.expiresAt <= now) {
      slot = { guestId, expiresAt: now + eligibilityWindow };
      slots.set(ipKey, slot);
    }

    response.set("Cache-Control", "no-store").json({
      success: true,
      message: "Guest session checked.",
      data: { guestId, scansRemaining: slot.guestId === guestId ? 1 : 0 },
    });
  });

  return router;
}
