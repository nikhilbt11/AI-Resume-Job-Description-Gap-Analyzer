import { isAnalysisResult, isRecord, type AnalysisResult, type AnalysisStage } from "./analysis";
import { cleanSuggestedSkills, isTailoredResumeResult } from "./tailor";
import { isSession, readSession, sameLogin, writeSession } from "./account-session";
import type { ScanMode, TailorRequest } from "../../shared/tailor.js";
import type { AccountSession, TailorCompletion } from "../../shared/account.js";
import type { FinalResumePayload, ResumeExportFormat } from "../../shared/resume-export.js";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");
const guestKey = "resume-gap.guest-id";
const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const streamType = "application/x-ndjson";
let refreshing: Promise<AccountSession | null> | undefined;

export type GuestSession = { guestId: string; scansRemaining: 0 | 1; bypassLimit: boolean };

async function withTimeout<T>(
  signal: AbortSignal,
  timeoutMs: number,
  operation: (requestSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    abort();
  }, timeoutMs);

  try {
    return await operation(controller.signal);
  } catch (error) {
    if (timedOut) throw new Error("The request timed out. Try again.");
    if (error instanceof TypeError && !signal.aborted) {
      throw new Error("The API connection was interrupted. Try again.");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

export class ApiError extends Error {
  constructor(message: string, public readonly code?: string, public readonly status?: number, public readonly retryAfter?: number) {
    super(message);
  }
}

export function errorMessage(failure: unknown, fallback: string) {
  if (failure instanceof ApiError && failure.status === 429) {
    return failure.message + (failure.retryAfter ? " Retry in " + failure.retryAfter + " seconds." : "");
  }
  return failure instanceof Error ? failure.message : fallback;
}

function readData(result: unknown, status?: number, retryAfter?: number): unknown {
  if (isRecord(result)) {
    if (result.success === false && typeof result.message === "string") {
      throw new ApiError(result.message, typeof result.code === "string" ? result.code : undefined, status, retryAfter);
    }
    if (result.success === true && "data" in result) return result.data;
  }
  throw new Error("The API returned an unexpected response.");
}

async function jsonData(response: Response): Promise<unknown> {
  if (!response.headers.get("Content-Type")?.includes("application/json")) {
    throw new ApiError("The API returned HTTP " + response.status + ".", undefined, response.status);
  }
  return readData(await response.json(), response.status, Number(response.headers.get("Retry-After")) || undefined);
}

function authFailure() {
  return new ApiError("Sign in to continue.", "AUTH_REQUIRED", 401);
}

export function refreshSession() {
  if (!refreshing) {
    const saved = readSession();
    // Each caller can abort its own request without interrupting a refresh shared by other callers.
    refreshing = withTimeout(new AbortController().signal, 10_000, async (signal) => {
      const response = await fetch("/api/auth/refresh", { method: "POST", credentials: "include", cache: "no-store", signal });
      const current = readSession();
      if (current?.token !== saved?.token) return current;
      if (response.status === 401) {
        if (saved) writeSession(null);
        return null;
      }
      const data = await jsonData(response);
      if (!isSession(data)) throw new Error("Unexpected session refresh response.");
      // The body read yields to other tabs. Respect any sign-in or sign-out that happened in the meantime.
      const latest = readSession();
      if (latest?.token !== saved?.token) return latest;
      const next = latest && saved && latest.user.credits !== saved.user.credits && sameLogin(latest.token, data.token)
        ? { ...data, user: { ...data.user, credits: latest.user.credits } }
        : data;
      writeSession(next);
      return next;
    }).finally(() => { refreshing = undefined; });
  }
  return refreshing;
}

async function apiFetch(path: string, init: RequestInit & { signal: AbortSignal }) {
  const authRoute = path.includes("/api/auth/");
  const absoluteUrl = /^https?:\/\//i.test(path);
  const url = absoluteUrl ? path : authRoute ? path : API_BASE_URL + path;
  const options = { ...init, cache: "no-store" as const, ...(authRoute ? { credentials: "include" as const } : {}) };
  const headers = new Headers(init.headers);
  const bearer = headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!bearer || (authRoute && path !== "/api/auth/me")) return fetch(url, options);

  const current = readSession();
  if (!current || !sameLogin(bearer, current.token)) throw authFailure();
  headers.set("Authorization", "Bearer " + current.token);
  const response = await fetch(url, { ...options, headers });
  if (response.status !== 401) return response;
  void response.body?.cancel().catch(() => {});
  init.signal.throwIfAborted();

  const latest = readSession();
  if (!latest || !sameLogin(current.token, latest.token)) throw authFailure();
  const refreshed = latest.token === current.token ? await refreshSession() : latest;
  init.signal.throwIfAborted();
  const retry = readSession();
  if (!refreshed || !retry || !sameLogin(current.token, retry.token)) throw authFailure();
  headers.set("Authorization", "Bearer " + retry.token);
  const retried = await fetch(url, { ...options, headers });
  if (retried.status === 401 && readSession()?.token === retry.token) writeSession(null);
  return retried;
}

export async function request(path: string, signal: AbortSignal, init?: RequestInit) {
  return withTimeout(signal, 10_000, async (requestSignal) => jsonData(await apiFetch(path, { ...init, signal: requestSignal })));
}

export async function checkHealth(signal: AbortSignal) {
  const data = await request("/api/health", signal);
  if (!isRecord(data) || data.status !== "ok") throw new Error("Unexpected health response.");
}

export async function checkGuest(signal: AbortSignal): Promise<GuestSession> {
  const savedId = localStorage.getItem(guestKey);
  const guestId = savedId && guestIdPattern.test(savedId) ? savedId.toLowerCase() : crypto.randomUUID();
  if (guestId !== savedId) localStorage.setItem(guestKey, guestId);

  const data = await request("/api/guest/session", signal, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guestId }),
  });
  if (!isRecord(data) || data.guestId !== guestId || (data.scansRemaining !== 0 && data.scansRemaining !== 1)) {
    throw new Error("Unexpected guest session response.");
  }
  return { guestId, scansRemaining: data.scansRemaining, bypassLimit: data.bypassLimit === true };
}

async function readAnalysisStream(stream: ReadableStream<Uint8Array>, onStage: (stage: AnalysisStage) => void) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        if (!line.trim()) continue;
        const item: unknown = JSON.parse(line);
        if (isRecord(item) && item.type === "progress") {
          if (item.stage === "extracting" || item.stage === "embedding" || item.stage === "scoring") onStage(item.stage);
        } else {
          return readData(item);
        }
      }
      if (done) break;
    }
    throw new Error("The analysis ended before results arrived. Try again.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function submitAnalysis(
  file: File,
  jdText: string,
  mode: ScanMode,
  owner: { guestId: string } | { token: string },
  signal: AbortSignal,
  onStage: (stage: AnalysisStage) => void,
) {
  const form = new FormData();
  const pdf = file.type === "application/pdf" ? file : new Blob([file], { type: "application/pdf" });
  form.set("resume", pdf, file.name);
  form.set("mode", mode);
  if (mode === "job_match") form.set("jdText", jdText);
  if ("guestId" in owner) form.set("guestId", owner.guestId);

  return withTimeout(signal, 100_000, async (requestSignal) => {
    const response = await apiFetch("/api/analyze", {
      method: "POST",
      headers: { Accept: streamType, ...("token" in owner ? { Authorization: "Bearer " + owner.token } : {}) },
      body: form,
      signal: requestSignal,
    });
    const data = response.ok && response.body && response.headers.get("Content-Type")?.includes(streamType)
      ? await readAnalysisStream(response.body, onStage)
      : await jsonData(response);
    if (!isAnalysisResult(data)) throw new Error("The API returned invalid analysis results.");
    return data;
  });
}

export function submitTailoring(input: TailorRequest, signal: AbortSignal, token?: string): Promise<TailorCompletion> {
  const { scanId, mode, chunks, parsedResume, jdSummary, missingKeywords, matchedKeywords } = input;
  return withTimeout(signal, 100_000, async (requestSignal) => {
    const data = await jsonData(await apiFetch("/api/tailor", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ scanId, mode, chunks, parsedResume, jdSummary, missingKeywords, matchedKeywords }),
      signal: requestSignal,
    }));
    if (!isTailoredResumeResult(data)) throw new Error("The API returned an invalid tailoring result.");
    const metadata = isRecord(data) ? data : {};
    return {
      ...cleanSuggestedSkills(data),
      savedScanId: "savedScanId" in metadata && typeof metadata.savedScanId === "string" ? metadata.savedScanId : undefined,
      credits: "credits" in metadata && typeof metadata.credits === "number" ? metadata.credits : undefined,
    };
  });
}

export function fetchResumeExport(resume: FinalResumePayload, format: ResumeExportFormat, signal: AbortSignal) {
  const mime = format === "pdf" ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return withTimeout(signal, 30_000, async (requestSignal) => {
    const response = await apiFetch("/api/export/" + format, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: mime },
      body: JSON.stringify(resume),
      signal: requestSignal,
    });
    if (!response.ok) {
      await jsonData(response);
      throw new Error("The export returned HTTP " + response.status + ".");
    }
    if (response.headers.get("Content-Type")?.split(";")[0]?.trim() !== mime) {
      throw new Error("The server did not return the requested document.");
    }
    const content = await response.arrayBuffer();
    const signature = format === "pdf" ? [37, 80, 68, 70, 45] : [80, 75, 3, 4];
    const bytes = new Uint8Array(content);
    if (bytes.length <= signature.length || !signature.every((byte, index) => bytes[index] === byte)) {
      throw new Error("The downloaded document is incomplete.");
    }
    return new Blob([content], { type: mime });
  });
}

export async function estimateResume(resume: FinalResumePayload, job: Pick<AnalysisResult, "jdSummary" | "roleTitle" | "mode">,
  roleFit: number | undefined, signal: AbortSignal): Promise<{ pages: number; score: number | null }> {
  const data = await request("/api/export/estimate", signal, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resume, jdSummary: job.jdSummary, roleTitle: job.roleTitle, mode: job.mode, roleFit }),
  });
  if (!isRecord(data) || typeof data.pages !== "number" || !Number.isInteger(data.pages) || data.pages < 1 ||
      (data.score !== null && (typeof data.score !== "number" || !Number.isFinite(data.score) || data.score < 0 || data.score > 100))) {
    throw new Error("The resume estimate is unavailable.");
  }
  return { pages: data.pages, score: data.score };
}
