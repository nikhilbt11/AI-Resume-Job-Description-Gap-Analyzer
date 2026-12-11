import { model, Schema, type Types } from "mongoose";
import type { SavedReview, ScanAnalysis } from "../../contracts/account.js";
import type { MatchedKeyword, MissingKeyword, TailoredResumeResult } from "../../contracts/tailor.js";
import type { FinalResumePayload } from "../../contracts/resume-export.js";

export interface ScanData {
  scanId: string;
  digest: string;
  userId: Types.ObjectId | null;
  guestId: string | null;
  roleTitle: string;
  companyOrTag: string;
  jdText: string;
  baselineScore: number;
  projectedScore: number;
  matchedKeywords: MatchedKeyword[];
  missingKeywords: MissingKeyword[];
  analysis: ScanAnalysis;
  tailoredResult: TailoredResumeResult;
  review: SavedReview | null;
  draft?: FinalResumePayload;
  state: "pending" | "complete";
  createdAt: Date;
}

const matchedKeywordSchema = new Schema<MatchedKeyword>({
  keyword: { type: String, required: true },
  chunkId: { type: String, required: true },
  matchedSection: { type: String, required: true },
  similarity: { type: Number, required: true, min: -1, max: 1 },
  matchType: { type: String, enum: ["Exact", "Equivalent", "Semantic"], required: true },
}, { _id: false });

const missingKeywordSchema = new Schema<MissingKeyword>({
  keyword: { type: String, required: true },
  priority: { type: String, enum: ["High", "Nice to Have"], required: true },
  coverage: { type: String, enum: ["Weak", "Missing"], required: true },
}, { _id: false });

const scanSchema = new Schema<ScanData>({
  scanId: { type: String, required: true, unique: true },
  digest: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  guestId: { type: String, default: null },
  roleTitle: { type: String, required: true },
  companyOrTag: { type: String, default: "" },
  jdText: { type: String, required: true },
  baselineScore: { type: Number, required: true, min: 0, max: 100 },
  projectedScore: { type: Number, required: true, min: 0, max: 100 },
  matchedKeywords: { type: [matchedKeywordSchema], required: true },
  missingKeywords: { type: [missingKeywordSchema], required: true },
  analysis: { type: Schema.Types.Mixed, required: true },
  tailoredResult: { type: Schema.Types.Mixed, required: true },
  review: { type: Schema.Types.Mixed, default: null },
  draft: { type: Schema.Types.Mixed },
  state: { type: String, enum: ["pending", "complete"], required: true },
  createdAt: { type: Date, default: Date.now },
}, { strict: "throw", minimize: false });

scanSchema.index({ userId: 1, state: 1, createdAt: -1 });
export const Scan = model<ScanData>("Scan", scanSchema);
