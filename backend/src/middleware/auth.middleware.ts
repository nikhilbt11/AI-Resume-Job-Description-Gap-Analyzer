import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { HttpError } from "../api.js";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string };
    }
  }
}

const claims = { issuer: "resume-gap", audience: "resume-gap-web" };
const refreshClaims = { ...claims, audience: "resume-gap-refresh" };
export const refreshLifetime = 30 * 24 * 60 * 60;

function userId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
}

export function createAuth(secret: string | undefined) {
  const optionalAuthMiddleware: RequestHandler = (request, _response, next) => {
    const token = request.get("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (secret && token) {
      try {
        const payload = jwt.verify(token, secret, { ...claims, algorithms: ["HS256"] });
        if (typeof payload !== "string" && userId(payload.sub)) {
          request.user = { id: payload.sub };
        }
      } catch {
        // An unverified bearer token grants no account access.
      }
    }
    next();
  };

  const requireAuthMiddleware: RequestHandler = (request, _response, next) => {
    if (!request.user) return next(new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED"));
    return next();
  };

  return {
    optionalAuthMiddleware,
    requireAuthMiddleware,
    tokenFor(id: string, sessionId?: string) {
      if (!secret) throw new HttpError(503, "Authentication is unavailable until JWT_SECRET is configured.");
      return jwt.sign({ sid: sessionId }, secret, {
        ...claims, algorithm: "HS256", subject: id, expiresIn: "15m", jwtid: randomUUID(),
      });
    },
    createRefreshToken(id: string) {
      if (!secret) throw new HttpError(503, "Authentication is unavailable until JWT_SECRET is configured.");
      const sessionId = randomUUID();
      const exp = Math.floor(Date.now() / 1_000) + refreshLifetime;
      const token = jwt.sign({ exp }, secret, {
        ...refreshClaims, algorithm: "HS256", subject: id, jwtid: sessionId,
      });
      return { token, sessionId, expiresAt: new Date(exp * 1_000) };
    },
    verifyRefreshToken(token: string | undefined) {
      if (!secret || !token) return;
      try {
        const payload = jwt.verify(token, secret, { ...refreshClaims, algorithms: ["HS256"] });
        if (typeof payload !== "string" && userId(payload.sub) && typeof payload.jti === "string") {
          return { userId: payload.sub, sessionId: payload.jti };
        }
      } catch {
        // Invalid and expired cookies are handled as missing sessions.
      }
    },
    configured: Boolean(secret),
  };
}

export type Auth = ReturnType<typeof createAuth>;
