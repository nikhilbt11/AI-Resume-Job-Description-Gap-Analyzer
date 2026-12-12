import { createHash } from "node:crypto";
import { ipKeyGenerator } from "express-rate-limit";
import type { ScanAnalysis } from "../contracts/account.js";
import type { AtsAudit, TailorRequest } from "../contracts/tailor.js";
import { HttpError } from "./api.js";

export function fingerprint(payload: TailorRequest) {
  const { scanId, chunks, jdSummary, missingKeywords, matchedKeywords, mode } = payload;
  const normalized = JSON.stringify({ scanId, chunks, jdSummary, missingKeywords, matchedKeywords, ...(mode === "general" ? { mode } : {}) }, (_key, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    }
    return value;
  });
  return createHash("sha256").update(normalized).digest("hex");
}

type ScanOwner = { userId: string } | { guestId: string; ipKey: string };
type PendingScan = {
  digest: string;
  baselineAudit: AtsAudit;
  roleTitle: string;
  expiresAt: number;
  busy: boolean;
  owner: ScanOwner;
  account?: { jdText: string; roleTitle: string; companyOrTag: string };
};

export function guestOwner(guestId: string, ip: string | undefined): ScanOwner {
  if (!ip) throw new HttpError(503, "Could not establish guest eligibility. Try again later.");
  return { guestId, ipKey: ipKeyGenerator(ip) };
}

export function createScanRegistry() {
  const scans = new Map<string, PendingScan>();
  const ttl = 24 * 60 * 60 * 1000;
  const maxScans = 10_000;

  return {
    record(analysis: ScanAnalysis & { baselineAudit: AtsAudit }, owner: ScanOwner, jdText: string, companyOrTag: string) {
      const now = Date.now();
      for (const [id, scan] of scans) {
        if (scan.expiresAt > now) break;
        if (!scan.busy) scans.delete(id);
      }
      if (scans.size >= maxScans) {
        const evictable = [...scans].find(([, scan]) => !scan.busy);
        if (!evictable) throw new HttpError(503, "Too many scans are in progress. Try again shortly.");
        scans.delete(evictable[0]);
      }
      scans.set(analysis.scanId, {
        digest: fingerprint(analysis), baselineAudit: analysis.baselineAudit, roleTitle: analysis.roleTitle, expiresAt: now + ttl, busy: false, owner,
        account: "userId" in owner ? { jdText, companyOrTag, roleTitle: analysis.roleTitle } : undefined,
      });
    },
    reserve(payload: TailorRequest, userId: string | undefined, ip: string | undefined) {
      const scan = scans.get(payload.scanId);
      const allowed = scan && ("userId" in scan.owner ? scan.owner.userId === userId
        : !userId && ip && scan.owner.ipKey === ipKeyGenerator(ip));
      if (!scan || !allowed || scan.expiresAt <= Date.now() || scan.digest !== fingerprint(payload)) {
        throw new HttpError(404, "This analysis is unavailable for the current session. Start a new scan.");
      }
      if (scan.busy) throw new HttpError(409, "A tailored resume is already being generated for this scan.");
      scan.busy = true;
      return {
        baselineAudit: scan.baselineAudit,
        roleTitle: scan.roleTitle,
        owner: scan.owner,
        account: scan.account,
        release: (completed: boolean) => {
          if (completed && "userId" in scan.owner) scans.delete(payload.scanId);
          else scan.busy = false;
        },
      };
    },
  };
}

export type ScanRegistry = ReturnType<typeof createScanRegistry>;
