import { Router } from "express";
import type { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import type { AccountUser, AccountSession } from "../../contracts/account.js";
import { HttpError, type ApiResponse } from "../api.js";
import { duplicateKey, requireDatabase } from "../database.js";
import type { Auth } from "../middleware/auth.middleware.js";
import { User, type UserData } from "../models/user.model.js";
import { signupEmail } from "../services/signup-email.js";

const trialLimitMessage = "Free trial credits already claimed on this device. Purchase a credit pack to continue.";
const trialSlots = [0, 1] as const;
const devicePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function signupSignals(request: Pick<Request, "ip" | "get">) {
  const device = request.get("X-Device-Id");
  return { signupIp: request.ip ? ipKeyGenerator(request.ip) : undefined,
    deviceId: device && devicePattern.test(device) ? device.toLowerCase() : undefined };
}

async function createSignup(account: Pick<UserData, "name" | "email" | "passwordHash" | "signupIp" |
  "deviceId" | "googleId" | "avatarUrl" | "authProvider"> & { canonicalEmail: string }) {
  if (account.signupIp) {
    for (const trialIpSlot of trialSlots) {
      for (const trialDeviceSlot of account.deviceId ? trialSlots : [undefined]) {
        try {
          return await User.create({ ...account, credits: 3, trialIpSlot, trialDeviceSlot });
        } catch (error) {
          if (!duplicateKey(error) || !error.keyPattern) throw error;
          if (Object.hasOwn(error.keyPattern, "trialIpSlot")) break;
          if (!Object.hasOwn(error.keyPattern, "trialDeviceSlot")) throw error;
        }
      }
    }
  }
  return User.create({ ...account, credits: 0, freeTrialCapped: true });
}

function googleAvatar(picture: string | undefined) {
  if (!picture || picture.length > 2_048) return undefined;
  const url = URL.parse(picture);
  if (url?.protocol === "https:" && !url.username && !url.password && !url.port &&
      (url.hostname === "googleusercontent.com" || url.hostname.endsWith(".googleusercontent.com"))) return url.href;
  return undefined;
}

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

export function createAuthRouter(auth: Auth, bypass: boolean, googleClientId?: string) {
  const router = Router();
  const google = googleClientId ? new OAuth2Client(googleClientId) : undefined;
  function profile(user: Pick<UserData, "name" | "email" | "credits" | "avatarUrl" | "freeTrialCapped"> & { _id: { toString(): string } }): AccountUser {
    return { id: user._id.toString(), name: user.name, email: user.email, credits: user.credits,
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      ...(user.freeTrialCapped ? { freeTrialCapped: true } : {}),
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
    const { canonicalEmail, disposable } = signupEmail(email);
    if (!canonicalEmail) throw new HttpError(400, "Enter a valid email address.");
    if (disposable) throw new HttpError(400, "Use a permanent email address to register.", "DISPOSABLE_EMAIL");
    const name = body && typeof body === "object" && "name" in body && typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 120) throw new HttpError(400, "Enter a name of up to 120 characters.");

    const passwordHash = await bcrypt.hash(password, 12);
    try {
      const account = await createSignup({ name, email, canonicalEmail, passwordHash, authProvider: "local", ...signupSignals(request) });
      const user = profile(account);
      response.status(201).json({
        success: true, message: user.freeTrialCapped ? trialLimitMessage : "Account created.", data: { user, token: auth.tokenFor(user.id) },
      } satisfies ApiResponse<AccountSession>);
    } catch (error) {
      if (duplicateKey(error)) throw new HttpError(409, "An account with that email already exists. Sign in instead.");
      throw error;
    }
  });

  router.post("/login", attempts, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    const { email, password } = credentials(request.body);
    const account = await User.findOne({ email }).select("+passwordHash");
    if (!account?.passwordHash) {
      await bcrypt.hash(password, 12);
      throw new HttpError(401, "Email or password is incorrect.");
    }
    if (!(await bcrypt.compare(password, account.passwordHash))) throw new HttpError(401, "Email or password is incorrect.");
    const user = profile(account);
    response.json({
      success: true, message: "Signed in.", data: { user, token: auth.tokenFor(user.id) },
    } satisfies ApiResponse<AccountSession>);
  });

  router.post("/google", attempts, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    if (!google || !googleClientId) throw new HttpError(503, "Google sign-in is unavailable.");
    const { body } = request;
    if (!body || typeof body !== "object" || !("idToken" in body) || typeof body.idToken !== "string" ||
        !body.idToken || body.idToken.length > 7_000) {
      throw new HttpError(400, "Provide a Google sign-in credential.");
    }
    const idToken = body.idToken;
    const ticket = await google.verifyIdToken({ idToken, audience: googleClientId }).catch(() => {
      throw new HttpError(401, "Google could not verify this sign-in. Try again.");
    });
    const identity = ticket.getPayload();
    if (!identity?.sub || identity.email_verified !== true || !identity.email) {
      throw new HttpError(401, "Google sign-in requires a verified email address.");
    }
    const googleId = identity.sub;
    const email = identity.email.trim().toLowerCase();
    const { canonicalEmail, disposable } = signupEmail(email);
    if (!canonicalEmail) throw new HttpError(400, "Google did not provide a valid email address.");
    const avatarUrl = googleAvatar(identity.picture);
    const matchingAccount = async () => await User.findOne({ googleId }).select("+googleId +passwordHash") ??
      await User.findOne({ email }).select("+googleId +passwordHash") ??
      await User.findOne({ canonicalEmail }).select("+googleId +passwordHash");
    let account = await matchingAccount();
    let created = false;
    if (!account) {
      if (disposable) throw new HttpError(400, "Use a permanent email address to register.", "DISPOSABLE_EMAIL");
      try {
        account = await createSignup({ name: identity.name?.trim().slice(0, 120) || email.split("@")[0], email,
          canonicalEmail, googleId, avatarUrl, authProvider: "google", ...signupSignals(request) });
        created = true;
      } catch (error) {
        if (!duplicateKey(error)) throw error;
        account = await matchingAccount();
        if (!account) throw new HttpError(409, "This account changed during sign-in. Try again.");
      }
    }

    if (account.googleId && account.googleId !== googleId) {
      throw new HttpError(409, "This email is already linked to another Google account.");
    }
    if (!account.googleId) {
      // Existing local addresses were never verified. Linking requires proof of the existing account.
      const password = "password" in body && typeof body.password === "string" ? body.password : "";
      if (request.user?.id !== account.id) {
        if (!password) throw new HttpError(409, "Enter your existing ResumeGap password to link Google.", "GOOGLE_LINK_CONFIRMATION");
        if (Buffer.byteLength(password, "utf8") > 72 || !account.passwordHash || !await bcrypt.compare(password, account.passwordHash)) {
          throw new HttpError(401, "The existing ResumeGap password is incorrect.");
        }
      }
      try {
        const linked = await User.findOneAndUpdate(
          { _id: account._id, $or: [{ googleId: { $exists: false } }, { googleId }] },
          { $set: { googleId, ...(avatarUrl && !account.avatarUrl ? { avatarUrl } : {}) } },
          { returnDocument: "after" },
        );
        if (!linked) throw new HttpError(409, "This email is already linked to another Google account.");
        account = linked;
      } catch (error) {
        if (duplicateKey(error)) throw new HttpError(409, "This Google account is already linked.");
        throw error;
      }
    } else if (avatarUrl && !account.avatarUrl) {
      const updated = await User.findOneAndUpdate({ _id: account._id, googleId, avatarUrl: { $exists: false } },
        { $set: { avatarUrl } }, { returnDocument: "after" });
      if (updated) account = updated;
    }
    const user = profile(account);
    response.status(created ? 201 : 200).json({
      success: true, message: created && user.freeTrialCapped ? trialLimitMessage : "Signed in.",
      data: { user, token: auth.tokenFor(user.id) },
    } satisfies ApiResponse<AccountSession>);
  });

  router.get("/me", auth.requireAuthMiddleware, async (request, response) => {
    const account = await User.findById(request.user?.id).select("name email credits freeTrialCapped avatarUrl");
    if (!account) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.json({ success: true, message: "Account loaded.", data: profile(account) } satisfies ApiResponse<AccountUser>);
  });

  return router;
}
