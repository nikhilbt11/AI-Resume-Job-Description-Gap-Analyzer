import { createHash } from "node:crypto";
import type { TailorRequest } from "../../shared/tailor.js";
import { HttpError } from "./api.js";

function fingerprint(payload: TailorRequest) {
  const normalized = JSON.stringify(payload, (_key, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
    }
    return value;
  });
  return createHash("sha256").update(normalized).digest("hex");
}

export function createScanRegistry() {
  const scans = new Map<string, { digest: string; baselineScore: number; expiresAt: number; busy: boolean }>();
  const ttl = 24 * 60 * 60 * 1000;
  const maxScans = 10_000;

  return {
    record(payload: TailorRequest, baselineScore: number) {
      const now = Date.now();
      for (const [id, scan] of scans) {
        if (scan.expiresAt > now) break;
        scans.delete(id);
      }
      if (scans.size >= maxScans) {
        const oldest = scans.keys().next().value;
        if (oldest) scans.delete(oldest);
      }
      scans.set(payload.scanId, { digest: fingerprint(payload), baselineScore, expiresAt: now + ttl, busy: false });
    },
    reserve(payload: TailorRequest) {
      const scan = scans.get(payload.scanId);
      if (!scan || scan.expiresAt <= Date.now() || scan.digest !== fingerprint(payload)) {
        throw new HttpError(404, "The original scan is unavailable or the analysis data has changed. Start a new scan.");
      }
      if (scan.busy) throw new HttpError(409, "A tailored resume is already being generated for this scan.");
      scan.busy = true;
      return { baselineScore: scan.baselineScore, release: () => { scan.busy = false; } };
    },
  };
}

export type ScanRegistry = ReturnType<typeof createScanRegistry>;
