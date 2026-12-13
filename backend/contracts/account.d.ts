import type { AtsAudit, ParsedResume, ScanMode, TailoredResumeResult, TailorRequest } from "./tailor.js";
import type { FinalResumePayload } from "./resume-export.js";

export interface AccountUser {
  id: string;
  name: string;
  email: string;
  credits: number;
  avatarUrl?: string;
  needsGoogleLink?: true;
  freeTrialCapped?: true;
  bypassLimit?: true;
}

export interface AccountSession {
  token: string;
  user: AccountUser;
}

export interface ScanAnalysis extends TailorRequest {
  roleTitle: string;
  baselineScore: number;
  baselineAudit?: AtsAudit;
  parsedResume?: ParsedResume;
}

export type ReviewDecision = { mode: "accept" | "original" | "edit"; text?: string };
export type SavedReview = { decisions: Record<string, ReviewDecision>; selectedSkills: string[] };
export type ScanListItem = {
  id: string;
  mode?: ScanMode;
  roleTitle: string;
  companyOrTag: string;
  baselineScore: number;
  projectedScore: number;
  createdAt: string;
};
export type SavedScan = ScanListItem & {
  jdText: string;
  analysis: ScanAnalysis;
  tailoredResult: TailoredResumeResult;
  review: SavedReview | null;
  draft?: FinalResumePayload;
};

export type TailorCompletion = TailoredResumeResult & { savedScanId?: string; credits?: number };
