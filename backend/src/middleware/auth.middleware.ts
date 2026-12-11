import type { RequestHandler } from "express";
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

export function createAuth(secret: string | undefined) {
  const optionalAuthMiddleware: RequestHandler = (request, _response, next) => {
    const token = request.get("Authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (secret && token) {
      try {
        const payload = jwt.verify(token, secret, { ...claims, algorithms: ["HS256"] });
        if (typeof payload !== "string" && typeof payload.sub === "string" && /^[a-f0-9]{24}$/i.test(payload.sub)) {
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
    tokenFor(userId: string) {
      if (!secret) throw new HttpError(503, "Authentication is unavailable until JWT_SECRET is configured.");
      return jwt.sign({}, secret, { ...claims, algorithm: "HS256", subject: userId, expiresIn: "24h" });
    },
    configured: Boolean(secret),
  };
}

export type Auth = ReturnType<typeof createAuth>;
