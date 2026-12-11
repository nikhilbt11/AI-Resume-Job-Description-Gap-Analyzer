import { Router } from "express";
import type { Request, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError, type ApiResponse } from "./api.js";

type GuestSession = { guestId: string; scansRemaining: 0 | 1; bypassLimit?: true };
type Slot = {
  guestId: string;
  ipKey: string;
  expiresAt: number;
  state: "available" | "reserved" | "used";
  pendingScan?: string;
};

const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const eligibilityWindow = 24 * 60 * 60 * 1000;

export function readGuestId(body: unknown) {
  if (!body || typeof body !== "object" || !("guestId" in body) ||
      typeof body.guestId !== "string" || !guestIdPattern.test(body.guestId)) {
    throw new HttpError(400, "guestId must be a version 4 UUID.");
  }
  return body.guestId.toLowerCase();
}

export function createGuestQuota(bypassLimit: boolean) {
  const byIp = new Map<string, Slot>();
  const byGuest = new Map<string, Slot>();
  let nextCleanup = 0;

  function expire(slot: Slot | undefined, now: number) {
    if (slot && slot.expiresAt <= now && slot.state !== "reserved") {
      byIp.delete(slot.ipKey);
      byGuest.delete(slot.guestId);
    }
  }

  function slotFor(guestId: string, ip: string | undefined) {
    if (!ip) throw new HttpError(503, "Could not establish guest eligibility. Try again later.");
    const ipKey = ipKeyGenerator(ip);
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const slot of byIp.values()) expire(slot, now);
      nextCleanup = now + 60_000;
    }

    expire(byIp.get(ipKey), now);
    expire(byGuest.get(guestId), now);
    const existing = byIp.get(ipKey);
    if (existing) return existing.guestId === guestId ? existing : undefined;
    if (byGuest.has(guestId)) return undefined;

    const slot: Slot = { guestId, ipKey, expiresAt: now + eligibilityWindow, state: "available" };
    byIp.set(ipKey, slot);
    byGuest.set(guestId, slot);
    return slot;
  }

  function eligibility(guestId: string, ip: string | undefined) {
    const slot = slotFor(guestId, ip);
    if (!slot || slot.state === "used") {
      throw new HttpError(403, "Sign up free to get 3 more resume tailoring credits!", "GUEST_LIMIT_REACHED");
    }
    if (slot.state === "reserved") throw new HttpError(409, "A scan is already in progress for this guest.");
    return slot;
  }

  return {
    session(guestId: string, ip: string | undefined): GuestSession {
      if (bypassLimit) return { guestId, scansRemaining: 1, bypassLimit: true };
      const slot = slotFor(guestId, ip);
      const scansRemaining = slot && slot.state !== "used" ? 1 : 0;
      return { guestId, scansRemaining };
    },
    reserveAnalysis(guestId: string, ip: string | undefined): (scanId?: string) => void {
      if (bypassLimit) return () => {};
      const slot = eligibility(guestId, ip);
      slot.state = "reserved";
      return (scanId) => {
        if (scanId) {
          slot.pendingScan = scanId;
          if (slot.expiresAt <= Date.now()) slot.expiresAt = Date.now() + eligibilityWindow;
        }
        slot.state = "available";
      };
    },
    reserveTailor(guestId: string, ip: string | undefined, scanId: string): (completed: boolean) => void {
      if (bypassLimit) return () => {};
      const slot = eligibility(guestId, ip);
      if (slot.pendingScan !== scanId) throw new HttpError(409, "Use the latest analysis to tailor this resume.");
      slot.state = "reserved";
      return (completed) => {
        slot.state = completed ? "used" : "available";
        if (completed) slot.pendingScan = undefined;
        // A scan spanning expiry still uses the slot for a full window.
        if (completed && slot.expiresAt <= Date.now()) slot.expiresAt = Date.now() + eligibilityWindow;
      };
    },
  };
}

export type GuestQuota = ReturnType<typeof createGuestQuota>;

export function createGuestRouter(quota: GuestQuota) {
  const router = Router();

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
    response.set("Cache-Control", "no-store").json({
      success: true,
      message: "Guest session checked.",
      data: quota.session(readGuestId(request.body), request.ip),
    });
  });

  return router;
}
