import { Router } from "express";
import type { CookieOptions, Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { OAuth2Client, type TokenPayload } from "google-auth-library";
import type { AccountUser, AccountSession } from "../../contracts/account.js";
import { HttpError, type ApiResponse } from "../api.js";
import { duplicateKey, requireDatabase } from "../database.js";
import { refreshLifetime, type Auth } from "../middleware/auth.middleware.js";
import { User, type UserData } from "../models/user.model.js";
import { signupEmail } from "../services/signup-email.js";

const trialLimitMessage = "Free trial credits already claimed on this device. Purchase a credit pack to continue.";
const trialSlots = [0, 1] as const;
const devicePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const refreshCookie = "rg_refresh_token";
const profileFields = "name email credits freeTrialCapped avatarUrl +googleId";
const defaultGoogleRedirectUri = "http://localhost:3000/login/callback";

export function getGoogleRedirectUri() {
  return process.env.GOOGLE_REDIRECT_URI?.trim() || defaultGoogleRedirectUri;
}

function readRefreshCookie(request: Request) {
  return request.get("Cookie")?.match(/(?:^|;\s*)rg_refresh_token=([\w.-]+)(?=;|$)/)?.[1];
}

function signupSignals(request: Pick<Request, "ip" | "get">) {
  const device = request.get("X-Device-Id");
  return { signupIp: request.ip ? ipKeyGenerator(request.ip) : undefined,
    deviceId: device && devicePattern.test(device) ? device.toLowerCase() : undefined };
}

async function createSignup(account: Pick<UserData, "name" | "email" | "signupIp" |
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

export function createAuthRouter(auth: Auth, bypass: boolean, frontendOrigins: string[], googleClientId?: string,
  googleRedirectUri = getGoogleRedirectUri()) {
  const router = Router();
  const google = googleClientId ? new OAuth2Client(googleClientId, process.env.GOOGLE_CLIENT_SECRET?.trim(), googleRedirectUri) : undefined;
  const cookieOptions: CookieOptions = {
    httpOnly: true, sameSite: "none", secure: process.env.NODE_ENV === "production", path: "/api/auth",
  };
  function profile(user: Pick<UserData, "name" | "email" | "credits" | "avatarUrl" | "freeTrialCapped" | "googleId"> & { _id: { toString(): string } }): AccountUser {
    return { id: user._id.toString(), name: user.name, email: user.email, credits: user.credits,
      ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
      ...(!user.googleId ? { needsGoogleLink: true } : {}),
      ...(user.freeTrialCapped ? { freeTrialCapped: true } : {}),
      ...(bypass ? { bypassLimit: true } : {}) };
  }
  const attempts = rateLimit({
    windowMs: 15 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
    handler: (_request, _response, next) => next(new HttpError(429, "Too many sign-in attempts. Try again later.")),
  });
  router.post(["/login", "/register"], (_request, response) => {
    response.set("Cache-Control", "no-store").status(410).json({
      success: false, message: "Please sign in using Google",
    } satisfies ApiResponse);
  });

  router.use((request, response, next) => {
    response.set("Cache-Control", "no-store");
    const origin = request.get("Origin");
    if (request.method === "POST" && origin && !frontendOrigins.includes(origin)) {
      return next(new HttpError(403, "This origin cannot change the account session."));
    }
    return next();
  });

  router.post("/refresh", async (request, response) => {
    const session = auth.verifyRefreshToken(readRefreshCookie(request));
    if (!session) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    requireDatabase();
    const account = await User.findOne({ _id: session.userId, refreshSessions: {
      $elemMatch: { id: session.sessionId, expiresAt: { $gt: new Date() } },
    } }).select(profileFields);
    if (!account) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.json({
      success: true, message: "Session refreshed.",
      data: { token: auth.tokenFor(account.id, session.sessionId), user: profile(account) },
    } satisfies ApiResponse<AccountSession>);
  });

  router.post("/logout", async (request, response) => {
    const session = auth.verifyRefreshToken(readRefreshCookie(request));
    if (session) {
      requireDatabase();
      await User.updateOne({ _id: session.userId }, { $pull: { refreshSessions: { id: session.sessionId } } });
    }
    response.clearCookie(refreshCookie, cookieOptions).json({
      success: true, message: "Signed out.", data: null,
    } satisfies ApiResponse<null>);
  });

  router.use((_request, _response, next) => {
    if (!auth.configured) return next(new HttpError(503, "Authentication is unavailable until JWT_SECRET is configured."));
    requireDatabase();
    return next();
  });

  async function issueGoogleSession(identity: TokenPayload, request: Request) {
    if (!identity.sub || identity.email_verified !== true || !identity.email) {
      throw new HttpError(401, "Google sign-in requires a verified email address.");
    }
    const googleId = identity.sub;
    const email = identity.email.trim().toLowerCase();
    const { canonicalEmail, disposable } = signupEmail(email);
    if (!canonicalEmail) throw new HttpError(400, "Google did not provide a valid email address.");
    const avatarUrl = googleAvatar(identity.picture);
    const matchingAccount = async () => await User.findOne({ googleId }).select("+googleId") ??
      await User.findOne({ email }).select("+googleId") ??
      await User.findOne({ canonicalEmail }).select("+googleId");
    let account = await matchingAccount();
    if (request.user && request.user.id !== account?.id) {
      throw new HttpError(409, "Choose the Google account that matches your ResumeGap email.");
    }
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
      const authoritative = canonicalEmail.endsWith("@gmail.com") || Boolean(identity.hd);
      if (!authoritative && request.user?.id !== account.id) {
        throw new HttpError(409, "To link this existing account, continue from its active ResumeGap session.", "GOOGLE_LINK_SESSION_REQUIRED");
      }
      try {
        const linked = await User.findOneAndUpdate(
          { _id: account._id, $or: [{ googleId: { $exists: false } }, { googleId }] },
          { $set: { googleId, authProvider: "google", ...(avatarUrl && !account.avatarUrl ? { avatarUrl } : {}) } },
          { returnDocument: "after" },
        ).select("+googleId");
        if (!linked) throw new HttpError(409, "This email is already linked to another Google account.");
        account = linked;
      } catch (error) {
        if (duplicateKey(error)) throw new HttpError(409, "This Google account is already linked.");
        throw error;
      }
    } else if (avatarUrl && !account.avatarUrl) {
      const updated = await User.findOneAndUpdate({ _id: account._id, googleId, avatarUrl: { $exists: false } },
        { $set: { avatarUrl } }, { returnDocument: "after" }).select("+googleId");
      if (updated) account = updated;
    }
    const user = profile(account);
    const refresh = auth.createRefreshToken(user.id);
    const previous = auth.verifyRefreshToken(readRefreshCookie(request));
    if (previous && previous.userId !== user.id) {
      await User.updateOne({ _id: previous.userId }, { $pull: { refreshSessions: { id: previous.sessionId } } });
    }
    await User.updateOne({ _id: account._id }, { $pull: { refreshSessions: { $or: [
      { expiresAt: { $lte: new Date() } },
      ...(previous?.userId === user.id ? [{ id: previous.sessionId }] : []),
    ] } } });
    const saved = await User.updateOne({ _id: account._id }, {
      $push: { refreshSessions: { id: refresh.sessionId, expiresAt: refresh.expiresAt } },
    });
    if (!saved.matchedCount) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    return { user, token: auth.tokenFor(user.id, refresh.sessionId), refreshToken: refresh.token,
      status: created ? 201 : 200, message: created && user.freeTrialCapped ? trialLimitMessage : "Signed in." };
  }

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
    const matchingAccount = async () => await User.findOne({ googleId }).select("+googleId") ??
      await User.findOne({ email }).select("+googleId") ??
      await User.findOne({ canonicalEmail }).select("+googleId");
    let account = await matchingAccount();
    if (request.user && request.user.id !== account?.id) {
      throw new HttpError(409, "Choose the Google account that matches your ResumeGap email.");
    }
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
      // A verified Google claim is authoritative for Gmail and Google Workspace mailboxes.
      const authoritative = canonicalEmail.endsWith("@gmail.com") || Boolean(identity.hd);
      if (!authoritative && request.user?.id !== account.id) {
        throw new HttpError(409, "To link this existing account, continue from its active ResumeGap session.", "GOOGLE_LINK_SESSION_REQUIRED");
      }
      try {
        const linked = await User.findOneAndUpdate(
          { _id: account._id, $or: [{ googleId: { $exists: false } }, { googleId }] },
          { $set: { googleId, authProvider: "google", ...(avatarUrl && !account.avatarUrl ? { avatarUrl } : {}) } },
          { returnDocument: "after" },
        ).select("+googleId");
        if (!linked) throw new HttpError(409, "This email is already linked to another Google account.");
        account = linked;
      } catch (error) {
        if (duplicateKey(error)) throw new HttpError(409, "This Google account is already linked.");
        throw error;
      }
    } else if (avatarUrl && !account.avatarUrl) {
      const updated = await User.findOneAndUpdate({ _id: account._id, googleId, avatarUrl: { $exists: false } },
        { $set: { avatarUrl } }, { returnDocument: "after" }).select("+googleId");
      if (updated) account = updated;
    }
    const user = profile(account);
    const refresh = auth.createRefreshToken(user.id);
    const previous = auth.verifyRefreshToken(readRefreshCookie(request));
    if (previous && previous.userId !== user.id) {
      await User.updateOne({ _id: previous.userId }, { $pull: { refreshSessions: { id: previous.sessionId } } });
    }
    await User.updateOne({ _id: account._id }, { $pull: { refreshSessions: { $or: [
      { expiresAt: { $lte: new Date() } },
      ...(previous?.userId === user.id ? [{ id: previous.sessionId }] : []),
    ] } } });
    const saved = await User.updateOne({ _id: account._id }, {
      $push: { refreshSessions: { id: refresh.sessionId, expiresAt: refresh.expiresAt } },
    });
    if (!saved.matchedCount) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.cookie(refreshCookie, refresh.token, { ...cookieOptions, maxAge: refreshLifetime * 1_000 })
      .status(created ? 201 : 200).json({
      success: true, message: created && user.freeTrialCapped ? trialLimitMessage : "Signed in.",
      data: { user, token: auth.tokenFor(user.id, refresh.sessionId) },
    } satisfies ApiResponse<AccountSession>);
  });

  router.post("/google/callback", attempts, async (request: Request<Record<string, never>, unknown, unknown>, response) => {
    if (!google || !googleClientId) throw new HttpError(503, "Google sign-in is unavailable.");
    const body = request.body;
    if (!body || typeof body !== "object" || !("code" in body) || typeof body.code !== "string" ||
        !body.code || body.code.length > 4_096) {
      throw new HttpError(400, "Provide the Google authorization code.");
    }
    const tokenResponse = await google.getToken({ code: body.code, redirect_uri: googleRedirectUri }).catch(() => {
      throw new HttpError(401, "Google authorization could not be completed. Try again.");
    });
    if (!tokenResponse.tokens.id_token) throw new HttpError(401, "Google did not return a sign-in credential.");
    const ticket = await google.verifyIdToken({ idToken: tokenResponse.tokens.id_token, audience: googleClientId }).catch(() => {
      throw new HttpError(401, "Google could not verify this sign-in. Try again.");
    });
    const identity = ticket.getPayload();
    if (!identity) throw new HttpError(401, "Google did not provide a valid profile.");
    const session = await issueGoogleSession(identity, request);
    response.cookie(refreshCookie, session.refreshToken, { ...cookieOptions, maxAge: refreshLifetime * 1_000 })
      .status(session.status).json({ success: true, message: session.message,
        data: { user: session.user, token: session.token } } satisfies ApiResponse<AccountSession>);
  });

  router.get("/me", auth.requireAuthMiddleware, async (request, response) => {
    const account = await User.findById(request.user?.id).select(profileFields);
    if (!account) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
    response.json({ success: true, message: "Account loaded.", data: profile(account) } satisfies ApiResponse<AccountUser>);
  });

  return router;
}
