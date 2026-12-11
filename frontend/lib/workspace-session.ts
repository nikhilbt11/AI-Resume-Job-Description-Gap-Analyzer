import type { SavedReview, SavedScan } from "../../shared/account.js";
import type { FinalResumePayload } from "../../shared/resume-export.js";
import type { TailoredResumeResult } from "../../shared/tailor.js";
import { isFinalResumePayload } from "../../backend/src/services/resume-layout";
import { getScan, isSavedReview, listScans } from "./account";
import { isAnalysisResult, isRecord, type AnalysisResult } from "./analysis";
import { ApiError } from "./api";
import { isTailoredResumeResult } from "./tailor";

export type ScanTab = "gap" | "review" | "export";
export type GuestWorkspace = {
  analysis: AnalysisResult;
  jdText: string;
  tailoredResult?: TailoredResumeResult;
  review?: SavedReview;
  draft?: FinalResumePayload;
  tab?: ScanTab;
};
type BrowserStore = "localStorage" | "sessionStorage";
const guestKey = "resume-gap.guest-workspace";
const fresh = "new";
const scanIdPattern = /^[a-f0-9]{24}$/i;
const activeKey = (userId: string) => "resume-gap.activeScanId." + userId;
const tabKey = (id: string) => "resume-gap.scan-tab." + id;

export function readBrowserValue(store: BrowserStore, key: string) {
  try { return window[store].getItem(key); } catch { return null; }
}

export function writeBrowserValue(store: BrowserStore, key: string, value: string | null) {
  try {
    if (value === null) window[store].removeItem(key);
    else window[store].setItem(key, value);
  } catch { /* The workspace remains available when browser storage is disabled or full. */ }
}

function isTab(value: unknown): value is ScanTab {
  return value === "gap" || value === "review" || value === "export";
}

export function readGuestWorkspace(): GuestWorkspace | undefined {
  const stored = readBrowserValue("sessionStorage", guestKey);
  if (!stored) return undefined;
  try {
    const value: unknown = JSON.parse(stored);
    if (!isRecord(value) || !isAnalysisResult(value.analysis) || typeof value.jdText !== "string" ||
        (value.tailoredResult !== undefined && !isTailoredResumeResult(value.tailoredResult)) ||
        (value.review !== undefined && !isSavedReview(value.review)) ||
        (value.draft !== undefined && !isFinalResumePayload(value.draft)) ||
        (value.tab !== undefined && !isTab(value.tab))) return undefined;
    return { analysis: value.analysis, jdText: value.jdText, tailoredResult: value.tailoredResult,
      review: value.review, draft: value.draft, tab: value.tab };
  } catch {
    return undefined;
  }
}

export function writeGuestWorkspace(workspace: GuestWorkspace | null) {
  writeBrowserValue("sessionStorage", guestKey, workspace ? JSON.stringify(workspace) : null);
}

export function setScanUrl(id: string | null) {
  const url = new URL(window.location.href);
  if (id === url.searchParams.get("scanId")) return;
  if (id) url.searchParams.set("scanId", id);
  else url.searchParams.delete("scanId");
  window.history.replaceState(window.history.state, "", url);
}

export function rememberActiveScan(userId: string, id: string | null) {
  writeBrowserValue("localStorage", activeKey(userId), id ?? fresh);
  setScanUrl(id);
}

export function readScanTab(id: string) {
  const value = readBrowserValue("sessionStorage", tabKey(id));
  return isTab(value) ? value : undefined;
}

export function rememberScanTab(id: string, tab: ScanTab) {
  writeBrowserValue("sessionStorage", tabKey(id), tab);
}

export async function loadActiveScan(token: string, userId: string, signal: AbortSignal): Promise<SavedScan | undefined> {
  const fromUrl = new URL(window.location.href).searchParams.get("scanId");
  const active = readBrowserValue("localStorage", activeKey(userId));
  if (!fromUrl && active === fresh) return undefined;

  const tried = new Set<string>();
  async function load(id: string | null) {
    if (!id || !scanIdPattern.test(id) || tried.has(id)) return undefined;
    tried.add(id);
    try {
      return await getScan(token, id, signal);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      return undefined;
    }
  }
  const explicit = await load(fromUrl) ?? await load(active);
  if (explicit) return explicit;
  for (const scan of await listScans(token, signal)) {
    const recovered = await load(scan.id);
    if (recovered) return recovered;
  }
  return undefined;
}
