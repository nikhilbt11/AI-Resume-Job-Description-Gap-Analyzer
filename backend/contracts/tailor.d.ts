export type ScanMode = "job_match" | "general";

export type ResumeChunk = { id: string; section: string; content: string; inferred?: boolean };

export type ParsedResume = {
  contact: { fullName: string; headline: string; email: string; phone: string; location: string; links: { label: string; url: string }[] };
  summary: string;
  skills: { category: string; items: string[] }[];
  experience: { title: string; company: string; location: string; dateRange: string; bullets: string[] }[];
  projects: { name: string; role: string; url: string; techStack: string[]; bullets: string[] }[];
  education: { degree: string; institution: string; dateRange: string; grade: string }[];
  certifications: string[];
  achievements: string[];
};

export type JdSummary = {
  requiredSkills: string[];
  preferredSkills: string[];
  keyResponsibilities: string[];
  domainKeywords: string[];
};

export type MatchedKeyword = {
  keyword: string;
  matchedSection: string;
  chunkId: string;
  similarity: number;
  matchType: "Exact" | "Equivalent" | "Semantic";
};

export type MissingKeyword = {
  keyword: string;
  priority: "High" | "Nice to Have";
  coverage: "Missing" | "Weak";
};

export type AtsPillarId = "hardSkills" | "experienceProof" | "roleFit" | "titleMatch" | "impact" | "hygiene" | "actionVerbs" | "skillsOrganization" | "roleDensity";
export type AtsPillar = { id: AtsPillarId; label: string; weight: number; score: number; detail: string };
export type AtsHygieneCheck = { label: string; status: "pass" | "warn"; detail: string };
export type AtsAudit = {
  totalScore: number;
  /** The benchmark role selected for a general-readiness audit. */
  targetRoleTitle?: string;
  numericImpactMetrics?: number;
  pillars: AtsPillar[];
  hygieneChecks: AtsHygieneCheck[];
  knockoutAlerts: string[];
  matchedKeywords: MatchedKeyword[];
  missingKeywords: MissingKeyword[];
};

export type TailorRequest = {
  scanId: string;
  mode?: ScanMode;
  chunks: ResumeChunk[];
  jdSummary: JdSummary;
  missingKeywords: MissingKeyword[];
  matchedKeywords: MatchedKeyword[];
  parsedResume?: ParsedResume;
};

export type SourceRange = { chunkId: string; start: number; end: number };

export type TailoredText = {
  id: string;
  original: string;
  rewritten: string;
  reason: string;
  keywordsAdded: string[];
  source: SourceRange | null;
};

export type TailoredBullet = TailoredText & { confidence: "high" | "medium" };

export type TailoredResumeResult = {
  baselineAudit?: AtsAudit;
  projectedAudit?: AtsAudit;
  baselineScore: number;
  projectedScore: number;
  newlyCoveredKeywords: string[];
  contactInfo: { name: string; email: string; phone: string; location: string; links: string[] };
  summary: TailoredText;
  experience: { id: string; role: string; company: string; duration: string; bullets: TailoredBullet[] }[];
  projects: { id: string; name: string; techStack: string[]; links?: string[]; bullets: TailoredBullet[] }[];
  skills: {
    originalCategories: { category: string; items: string[] }[];
    suggestedAdditions: string[];
    evidence: { keyword: string; quote: string; source: SourceRange }[];
  };
};
