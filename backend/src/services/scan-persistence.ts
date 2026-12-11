import type { HydratedDocument } from "mongoose";
import type { ScanAnalysis, TailorCompletion } from "../../../shared/account.js";
import type { TailoredResumeResult, TailorRequest } from "../../../shared/tailor.js";
import { HttpError } from "../api.js";
import { duplicateKey, requireDatabase } from "../database.js";
import { Scan, type ScanData } from "../models/scan.model.js";
import { User } from "../models/user.model.js";
import { fingerprint } from "../scan-registry.js";

function insufficientCredits() {
  return new HttpError(402, "You have no credits left.", "INSUFFICIENT_CREDITS");
}

async function wallet(userId: string) {
  requireDatabase();
  const user = await User.findById(userId).select("credits").lean();
  if (!user) throw new HttpError(401, "Sign in to continue.", "AUTH_REQUIRED");
  return user.credits;
}

export async function requireCredit(userId: string, bypass: boolean) {
  const credits = await wallet(userId);
  if (!bypass && credits <= 0) throw insufficientCredits();
}

async function complete(scan: HydratedDocument<ScanData>, userId: string): Promise<TailorCompletion> {
  if (scan.state === "pending") {
    // The result already exists. This conditional wallet update records its debit exactly once.
    const debit = await User.updateOne(
      { _id: userId, credits: { $gt: 0 }, chargedScanIds: { $ne: scan.scanId } },
      { $inc: { credits: -1, freeScansUsed: 1 }, $addToSet: { chargedScanIds: scan.scanId } },
    );
    if (!debit.modifiedCount && !await User.exists({ _id: userId, chargedScanIds: scan.scanId })) {
      await wallet(userId);
      throw insufficientCredits();
    }
    await Scan.updateOne({ _id: scan._id, userId, state: "pending" }, { $set: { state: "complete" } });
  }
  return { ...scan.tailoredResult, savedScanId: scan.id, credits: await wallet(userId) };
}

export async function replayScan(userId: string, payload: TailorRequest) {
  requireDatabase();
  const saved = await Scan.findOne({ userId, scanId: payload.scanId });
  if (!saved) return undefined;
  if (saved.digest !== fingerprint(payload)) throw new HttpError(404, "This scan does not match the saved analysis.");
  return complete(saved, userId);
}

export async function saveScan(
  userId: string, analysis: ScanAnalysis, jdText: string, companyOrTag: string, result: TailoredResumeResult, bypass: boolean,
) {
  requireDatabase();
  const { scanId, roleTitle, baselineScore, matchedKeywords, missingKeywords } = analysis;
  let saved: HydratedDocument<ScanData>;
  try {
    saved = await Scan.create({
      userId, scanId, digest: fingerprint(analysis), roleTitle, companyOrTag, jdText, baselineScore,
      projectedScore: result.projectedScore, matchedKeywords, missingKeywords,
      analysis, tailoredResult: result, state: bypass ? "complete" : "pending",
    });
  } catch (error) {
    if (!duplicateKey(error)) throw error;
    const existing = await replayScan(userId, analysis);
    if (existing) return existing;
    throw new HttpError(409, "This analysis is already linked to a saved scan.");
  }
  return complete(saved, userId);
}

export async function reconcileScans(userId: string) {
  requireDatabase();
  if (!await Scan.exists({ userId, state: "pending" })) return;
  const user = await User.findById(userId).select("chargedScanIds").lean();
  if (!user?.chargedScanIds?.length) return;
  await Scan.updateMany(
    { userId, state: "pending", scanId: { $in: user.chargedScanIds } },
    { $set: { state: "complete" } },
  );
}
