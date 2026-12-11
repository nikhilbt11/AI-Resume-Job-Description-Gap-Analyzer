import { isAnalysisResult, isRecord, type AnalysisStage } from "./analysis";
import { cleanSuggestedSkills, isTailoredResumeResult } from "./tailor";
import type { TailorRequest } from "../../shared/tailor.js";

const apiUrl = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");
const guestKey = "resume-gap.guest-id";
const guestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const streamType = "application/x-ndjson";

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

function readData(result: unknown): unknown {
  if (isRecord(result)) {
    if (result.success === false && typeof result.message === "string") throw new Error(result.message);
    if (result.success === true && "data" in result) return result.data;
  }
  throw new Error("The API returned an unexpected response.");
}

async function jsonData(response: Response): Promise<unknown> {
  if (!response.headers.get("Content-Type")?.includes("application/json")) {
    throw new Error("The API returned HTTP " + response.status + ".");
  }
  return readData(await response.json());
}

async function request(path: string, signal: AbortSignal, init?: RequestInit) {
  return withTimeout(signal, 5000, async (requestSignal) => jsonData(await fetch(apiUrl + path, {
    ...init, signal: requestSignal, cache: "no-store",
  })));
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
  guestId: string,
  signal: AbortSignal,
  onStage: (stage: AnalysisStage) => void,
) {
  const form = new FormData();
  const pdf = file.type === "application/pdf" ? file : new Blob([file], { type: "application/pdf" });
  form.set("resume", pdf, file.name);
  form.set("jdText", jdText);
  form.set("guestId", guestId);

  return withTimeout(signal, 100_000, async (requestSignal) => {
    const response = await fetch(apiUrl + "/api/analyze", {
      method: "POST",
      headers: { Accept: streamType },
      body: form,
      signal: requestSignal,
      cache: "no-store",
    });
    const data = response.ok && response.body && response.headers.get("Content-Type")?.includes(streamType)
      ? await readAnalysisStream(response.body, onStage)
      : await jsonData(response);
    if (!isAnalysisResult(data)) throw new Error("The API returned invalid analysis results.");
    return data;
  });
}

export function submitTailoring(input: TailorRequest, signal: AbortSignal) {
  const { scanId, chunks, jdSummary, missingKeywords, matchedKeywords } = input;
  return withTimeout(signal, 100_000, async (requestSignal) => {
    const data = await jsonData(await fetch(apiUrl + "/api/tailor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scanId, chunks, jdSummary, missingKeywords, matchedKeywords }),
      signal: requestSignal,
      cache: "no-store",
    }));
    if (!isTailoredResumeResult(data)) throw new Error("The API returned an invalid tailoring result.");
    return cleanSuggestedSkills(data);
  });
}
