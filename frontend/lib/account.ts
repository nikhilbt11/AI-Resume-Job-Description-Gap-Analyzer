import type { AccountSession, AccountUser, SavedReview, SavedScan, ScanListItem } from "../../shared/account.js";
import type { FinalResumePayload } from "../../shared/resume-export.js";
import { isFinalResumePayload } from "../../backend/src/services/resume-layout";
import { API_BASE_URL, ApiError, refreshSession, request } from "./api";
import { isSession, isUser, readSession, sameLogin, writeSession } from "./account-session";
import { isAnalysisResult, isRecord } from "./analysis";
import { isTailoredResumeResult } from "./tailor";

export const freeTrialLimitMessage = "Free trial credits already claimed on this device. Purchase a credit pack to continue.";
const oauthStateKey = "resume-gap.oauth-state";
const deviceKey = "resume-gap.signup-device";
const reviewWrites = new Map<string, { pending: SavedReview | undefined; done: Promise<void> }>();

function signupDevice() {
  try {
    const deviceId = window.localStorage.getItem(deviceKey) || window.crypto.randomUUID();
    window.localStorage.setItem(deviceKey, deviceId);
    return deviceId;
  } catch {
    return undefined;
  }
}

function isScanItem(value: unknown): value is ScanListItem {
  return isRecord(value) && typeof value.id === "string" && typeof value.roleTitle === "string" &&
    typeof value.companyOrTag === "string" && typeof value.baselineScore === "number" &&
    typeof value.projectedScore === "number" && typeof value.createdAt === "string";
}

export function isSavedReview(value: unknown): value is SavedReview {
  return isRecord(value) && isRecord(value.decisions) && Array.isArray(value.selectedSkills) &&
    value.selectedSkills.every((item: unknown) => typeof item === "string") &&
    Object.values(value.decisions).every((decision: unknown) => isRecord(decision) &&
      (decision.mode === "accept" || decision.mode === "original" || decision.mode === "edit") &&
      (decision.text === undefined || typeof decision.text === "string"));
}

function isSavedScan(value: unknown): value is SavedScan {
  return isRecord(value) && typeof value.jdText === "string" && isAnalysisResult(value.analysis) &&
    isTailoredResumeResult(value.tailoredResult) && (value.review === null || isSavedReview(value.review)) &&
    (value.draft === undefined || isFinalResumePayload(value.draft)) && isScanItem(value);
}

function authorized(token: string) {
  return { Authorization: "Bearer " + token };
}

export async function authenticateWithGoogle(idToken: string, signal: AbortSignal, existingToken?: string): Promise<AccountSession> {
  const deviceId = signupDevice();
  const data = await request("/api/auth/google", signal, {
    method: "POST", headers: {
      "Content-Type": "application/json", ...(deviceId ? { "X-Device-Id": deviceId } : {}),
      ...(existingToken ? authorized(existingToken) : {}),
    },
    body: JSON.stringify({ idToken }),
  });
  if (!isSession(data)) throw new Error("Unexpected sign-in response.");
  return data;
}

export function beginGoogleOAuth() {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) throw new Error("Google sign-in is currently unavailable.");
  const state = crypto.randomUUID();
  localStorage.setItem(oauthStateKey, state);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI?.trim() || "http://localhost:3000/login/callback",
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  window.location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + params.toString());
}

export async function completeGoogleOAuth(code: string, state: string | null, signal: AbortSignal, existingToken?: string) {
  if (!state || localStorage.getItem(oauthStateKey) !== state) {
    throw new Error("The Google sign-in request expired. Start again.");
  }
  const data = await request(API_BASE_URL + "/api/auth/google/callback", signal, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(existingToken ? authorized(existingToken) : {}) },
    body: JSON.stringify({ code }),
  });
  if (!isSession(data)) throw new Error("Unexpected sign-in response.");
  localStorage.removeItem(oauthStateKey);
  localStorage.removeItem("rg_guest_mode");
  writeSession(data);
  return data;
}

export async function currentUser(token: string, signal: AbortSignal): Promise<AccountUser> {
  const data = await request("/api/auth/me", signal, { headers: authorized(token) });
  if (!isUser(data)) throw new Error("Unexpected account response.");
  return data;
}

export async function restoreSession(signal: AbortSignal) {
  const saved = readSession();
  if (!saved) {
    await refreshSession();
    return readSession();
  }
  try {
    const user = await currentUser(saved.token, signal);
    const current = readSession();
    if (!signal.aborted && current?.token === saved.token && current.user.credits === saved.user.credits) {
      writeSession({ token: current.token, user });
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    await refreshSession();
  }
  return readSession();
}

export async function logout(token: string) {
  await request("/api/auth/logout", new AbortController().signal, { method: "POST" });
  const current = readSession();
  if (current && sameLogin(token, current.token)) writeSession(null);
}

export async function listScans(token: string, signal: AbortSignal): Promise<ScanListItem[]> {
  const data = await request("/api/scans", signal, { headers: authorized(token) });
  if (!Array.isArray(data) || !data.every(isScanItem)) throw new Error("Unexpected scan history response.");
  return data;
}

export async function getScan(token: string, id: string, signal: AbortSignal): Promise<SavedScan> {
  await reviewWrites.get(id)?.done.catch(() => {});
  const data = await request("/api/scans/" + encodeURIComponent(id), signal, { headers: authorized(token) });
  if (!isSavedScan(data)) throw new Error("Unexpected saved scan response.");
  return data;
}

export async function deleteScan(token: string, id: string, signal: AbortSignal) {
  await reviewWrites.get(id)?.done.catch(() => {});
  await request("/api/scans/" + encodeURIComponent(id), signal, { method: "DELETE", headers: authorized(token) });
}

export async function saveResumeDraft(token: string, id: string, draft: FinalResumePayload, signal: AbortSignal) {
  await request("/api/scans/" + encodeURIComponent(id), signal, {
    method: "PATCH", headers: { ...authorized(token), "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
}

export function saveReview(token: string, id: string, review: SavedReview) {
  const writing = reviewWrites.get(id);
  if (writing) {
    writing.pending = review;
    return writing.done;
  }
  const queue: { pending: SavedReview | undefined; done: Promise<void> } = { pending: review, done: Promise.resolve() };
  queue.done = Promise.resolve().then(async () => {
    while (queue.pending) {
      const update = queue.pending;
      queue.pending = undefined;
      await request("/api/scans/" + encodeURIComponent(id) + "/review", new AbortController().signal, {
        method: "PATCH", headers: { ...authorized(token), "Content-Type": "application/json" },
        body: JSON.stringify(update),
      });
    }
  }).finally(() => reviewWrites.delete(id));
  reviewWrites.set(id, queue);
  return queue.done;
}
