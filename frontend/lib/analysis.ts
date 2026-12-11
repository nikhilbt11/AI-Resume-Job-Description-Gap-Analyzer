import type { AtsAudit, TailorRequest } from "../../shared/tailor.js";

export type AnalysisStage = "extracting" | "embedding" | "scoring";

export type AnalysisResult = TailorRequest & {
  roleTitle: string;
  baselineScore: number;
  baselineAudit?: AtsAudit;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object";
}

function recordList(value: unknown, valid: (item: Record<string, unknown>) => boolean) {
  return Array.isArray(value) && value.every((item: unknown) => isRecord(item) && valid(item));
}

function stringList(value: unknown) {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

const pillarIds = ["hardSkills", "roleFit", "experienceProof", "titleMatch", "impact", "hygiene"];
const auditScore = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;

export function isAtsAudit(value: unknown): value is AtsAudit {
  return isRecord(value) && auditScore(value.totalScore) &&
    Array.isArray(value.pillars) && value.pillars.length === pillarIds.length &&
    recordList(value.pillars, ({ id, label, weight, score, detail }) => typeof id === "string" && pillarIds.includes(id) &&
      typeof label === "string" && auditScore(weight) && auditScore(score) && typeof detail === "string") &&
    recordList(value.hygieneChecks, ({ label, status, detail }) => typeof label === "string" &&
      (status === "pass" || status === "warn") && typeof detail === "string") && stringList(value.knockoutAlerts) &&
    Array.isArray(value.matchedKeywords) && Array.isArray(value.missingKeywords);
}

export function isAnalysisResult(value: unknown): value is AnalysisResult {
  return isRecord(value) && typeof value.scanId === "string" && typeof value.roleTitle === "string" &&
    typeof value.baselineScore === "number" && value.baselineScore >= 0 && value.baselineScore <= 100 &&
    (value.baselineAudit === undefined || isAtsAudit(value.baselineAudit)) &&
    recordList(value.matchedKeywords, ({ keyword, matchedSection, chunkId, similarity, matchType }) =>
      typeof keyword === "string" && typeof matchedSection === "string" && typeof chunkId === "string" &&
      typeof similarity === "number" && similarity >= -1 && similarity <= 1 &&
      (matchType === "Exact" || matchType === "Equivalent" || matchType === "Semantic")) &&
    recordList(value.missingKeywords, ({ keyword, priority, coverage }) =>
      typeof keyword === "string" && (priority === "High" || priority === "Nice to Have") &&
      (coverage === "Weak" || coverage === "Missing")) &&
    recordList(value.chunks, ({ id, section, content }) =>
      typeof id === "string" && typeof section === "string" && typeof content === "string") &&
    isRecord(value.jdSummary) && stringList(value.jdSummary.requiredSkills) &&
    stringList(value.jdSummary.preferredSkills) && stringList(value.jdSummary.keyResponsibilities) &&
    stringList(value.jdSummary.domainKeywords);
}
