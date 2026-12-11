import type { TailorRequest } from "../../shared/tailor.js";

export type AnalysisStage = "extracting" | "embedding" | "scoring";

export type AnalysisResult = TailorRequest & {
  roleTitle: string;
  baselineScore: number;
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

export function isAnalysisResult(value: unknown): value is AnalysisResult {
  return isRecord(value) && typeof value.scanId === "string" && typeof value.roleTitle === "string" &&
    typeof value.baselineScore === "number" && value.baselineScore >= 0 && value.baselineScore <= 100 &&
    recordList(value.matchedKeywords, ({ keyword, matchedSection, chunkId, similarity, matchType }) =>
      typeof keyword === "string" && typeof matchedSection === "string" && typeof chunkId === "string" &&
      typeof similarity === "number" && similarity >= -1 && similarity <= 1 &&
      (matchType === "Exact" || matchType === "Semantic")) &&
    recordList(value.missingKeywords, ({ keyword, priority, coverage }) =>
      typeof keyword === "string" && (priority === "High" || priority === "Nice to Have") &&
      (coverage === "Weak" || coverage === "Missing")) &&
    recordList(value.chunks, ({ id, section, content }) =>
      typeof id === "string" && typeof section === "string" && typeof content === "string") &&
    isRecord(value.jdSummary) && stringList(value.jdSummary.requiredSkills) &&
    stringList(value.jdSummary.preferredSkills) && stringList(value.jdSummary.keyResponsibilities) &&
    stringList(value.jdSummary.domainKeywords);
}
