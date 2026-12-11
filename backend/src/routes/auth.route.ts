import { Router } from "express";
import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import type { AccountUser, AccountSession } from "../../contracts/account.js";
import { HttpError, type ApiResponse } from "../api.js";
import { duplicateKey, requireDatabase } from "../database.js";
import type { Auth } from "../middleware/auth.middleware.js";
import { User } from "../models/user.model.js";

function credentials(body: unknown) {
  if (!body || typeof body !== "object" || !("email" in body) || !("password" in body) ||
      typeof body.email !== "string" || typeof body.password !== "string") {
    throw new HttpError(400, "Enter an email and password.");
  }
  const email = body.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  const password = body.password;
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    throw new HttpError(400, "Use a password of at least 8 characters and no more than 72 bytes.");
  }
  return { email, password };
}

export function createAuthRouter(auth: Auth, bypass: boolean) {
  const router = Router();
  function profile(user: { _id: { toString(): string }; name: string; email: string; credits: number }): AccountUser {
    return { id: user._id.toString(), name: user.name, email: user.email, credits: user.credits,
      ...(bypass ? { bypassLimit: true } : {}) };
  }
  const attempts = rateLimit({
    windowMs: 15 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, "Too many sign-in attempts. Try again later.")),
  });
  router.use((_request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (!auth.configured) return next(new HttpError(503, "Authentication is unavailable until JWT_SECRET is configured."));
    requireDatabase();
    return next();
  });

  router.post("/register", attempts, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    const { body } = request;
    const { email, password } = credentials(body);
    const name = body && typeof body === "object" && "name" in body && typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) throw new HttpError(400, "Enter a name of up to 120 characters.");

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const account = await User.create({ name, email, passwordHash });
      const user = profile(account);
      response.status(201).json({
        success: true, message: "Account created.", data: { user, token: auth.tokenFor(user.id) },
      } satisfies ApiResponse<AccountSession>);
    } catch (error) {
      if (duplicateKey(error)) throw new HttpError(409, "An account with that email already exists. Sign in instead.");
      throw error;
    }
  });

  router.post("/login", attempts, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    const { email, password } = credentials(request.body);
    const account = await User.findOne({ email }).select("+passwordHash");
    if (!account) {
      await bcrypt.hash(password, 12);
      throw new HttpError(401, "Email or password is incorrect.");
    }
    if (!(await bcrypt.compare(password, account.passwordHash))) throw new HttpError(401, "Email or password is incorrect.");
    const user = profile(account);
    response.json({
      success: true, message: "Signed in.", data: { user, token: auth.tokenFor(user.id) },
    } satisfies ApiResponse<AccountSession>);
  });

  router.get("/me", auth.requireAuthMiddleware, async (request, response) => {
    const account = await User.findById(request.user?.id).select("name email credits");
    if (!account) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.json({ success: true, message: "Account loaded.", data: profile(account) } satisfies ApiResponse<AccountUser>);
  });

  return router;
}
