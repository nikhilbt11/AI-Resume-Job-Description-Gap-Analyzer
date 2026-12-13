import type { ParsedResume, ResumeChunk, SourceRange, TailoredResumeResult, TailoredText } from "../../shared/tailor.js";
import type { FinalResumePayload } from "../../shared/resume-export.js";
import { normalizeRoleDates, substantiveChange } from "../../backend/src/services/resume-hygiene";
import { isAtsAudit, isRecord } from "./analysis";

export type Decision = { mode: "accept" | "original" | "edit"; text?: string };
type Decisions = Record<string, Decision>;

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

function records(value: unknown, valid: (item: Record<string, unknown>) => boolean) {
  return Array.isArray(value) && value.every((item: unknown) => isRecord(item) && valid(item));
}

function isRange(value: unknown): value is SourceRange {
  return isRecord(value) && typeof value.chunkId === "string" && typeof value.start === "number" &&
    typeof value.end === "number" && Number.isInteger(value.start) && Number.isInteger(value.end) &&
    value.start >= 0 && value.end > value.start;
}

function isTailoredText(value: unknown): value is TailoredText {
  return isRecord(value) && typeof value.id === "string" && typeof value.original === "string" &&
    typeof value.rewritten === "string" && typeof value.reason === "string" &&
    stringArray(value.keywordsAdded) && (value.source === null || isRange(value.source));
}

function bullets(value: unknown) {
  return records(value, (bullet) => (bullet.confidence === "high" || bullet.confidence === "medium") &&
    isRange(bullet.source) && isTailoredText(bullet));
}

function score(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

export function isTailoredResumeResult(value: unknown): value is TailoredResumeResult {
  return isRecord(value) && score(value.baselineScore) && score(value.projectedScore) &&
    (value.baselineAudit === undefined || isAtsAudit(value.baselineAudit)) &&
    (value.projectedAudit === undefined || isAtsAudit(value.projectedAudit)) &&
    stringArray(value.newlyCoveredKeywords) && isTailoredText(value.summary) &&
    isRecord(value.contactInfo) && typeof value.contactInfo.name === "string" &&
    typeof value.contactInfo.email === "string" && typeof value.contactInfo.phone === "string" &&
    typeof value.contactInfo.location === "string" && stringArray(value.contactInfo.links) &&
    records(value.experience, ({ id, role, company, duration, bullets: items }) =>
      typeof id === "string" && typeof role === "string" && typeof company === "string" &&
      typeof duration === "string" && bullets(items)) &&
    records(value.projects, ({ id, name, techStack, links, bullets: items }) =>
      typeof id === "string" && typeof name === "string" && stringArray(techStack) && (links === undefined || stringArray(links)) && bullets(items)) &&
    isRecord(value.skills) && stringArray(value.skills.suggestedAdditions) &&
    records(value.skills.originalCategories, ({ category, items }) => typeof category === "string" && stringArray(items)) &&
    records(value.skills.evidence, ({ keyword, quote, source }) =>
      typeof keyword === "string" && typeof quote === "string" && isRange(source));
}

export function cleanSuggestedSkills(result: TailoredResumeResult): TailoredResumeResult {
  const { skills } = result;
  const suggestedAdditions = [...new Set(skills.suggestedAdditions)].filter((label) =>
    label.length <= 60 &&
    /^(?:\.?[\p{L}\p{N}][\p{L}\p{N}+#&/.-]*)(?: \.?[\p{L}\p{N}][\p{L}\p{N}+#&/.-]*){0,2}$/u.test(label) &&
    !/[./-]$/.test(label) &&
    !/^(?:I|we|built|created|developed|delivered|implemented|improved|leveraged|used|worked|helped|managed|led|designed|deployed|responsible|experienced|knowledge|expertise|familiar)(?:\s|$)/i.test(label));
  const evidence = skills.evidence.filter(({ keyword }) => suggestedAdditions.includes(keyword));
  return { ...result, skills: { ...skills, suggestedAdditions, evidence } };
}

export function reviewItems(result: TailoredResumeResult) {
  return [result.summary, ...result.experience.flatMap(({ bullets }) => bullets),
    ...result.projects.flatMap(({ bullets }) => bullets)].filter((item) => item.source !== null);
}

function resolvedText(item: TailoredText, decision: Decision | undefined) {
  if (decision?.mode === "original") return item.original;
  if (decision?.mode === "edit") return decision.text?.trim() || item.original;
  return substantiveChange(item.original, item.rewritten) ? item.rewritten : item.original;
}

export function buildReview(
  result: TailoredResumeResult,
  chunks: ResumeChunk[],
  decisions: Decisions = {},
  selectedSkills = result.skills.suggestedAdditions,
  parsedResume?: ParsedResume,
) {
  const items = reviewItems(result);
  const text = (item: TailoredText) => resolvedText(item, decisions[item.id]);
  const sections = chunks.map((chunk) => {
    const edits = items.flatMap((item) => {
      const source = item.source;
      if (!source || source.chunkId !== chunk.id || chunk.content.slice(source.start, source.end) !== item.original) return [];
      return [{ ...source, text: text(item) }];
    });
    let content = chunk.content;
    let lastStart = content.length;
    for (const edit of edits.sort((a, b) => b.start - a.start)) {
      if (edit.end > lastStart) continue;
      content = content.slice(0, edit.start) + edit.text + content.slice(edit.end);
      lastStart = edit.start;
    }
    return { ...chunk, content };
  });
  if (selectedSkills.length) sections.push({ id: "review-skills", section: "Skills", content: selectedSkills.join(", ") });

  const finalResumeState = {
    contactInfo: result.contactInfo,
    summary: text(result.summary),
    experience: result.experience.map(({ bullets, ...job }) => ({
      ...job, bullets: bullets.map((item) => ({ id: item.id, text: text(item) })),
    })),
    projects: result.projects.map(({ bullets, ...project }) => ({
      ...project, bullets: bullets.map((item) => ({ id: item.id, text: text(item) })),
    })),
    skills: { categories: result.skills.originalCategories, additions: selectedSkills },
    sections,
    parsedResume,
  };

  return {
    decisions,
    selectedSkills,
    finalResumeState,
    changedCount: items.filter((item) => substantiveChange(item.original, text(item))).length,
  };
}

export type ResumeReview = ReturnType<typeof buildReview>;

export function finalResumePayload(draft: ResumeReview["finalResumeState"]): FinalResumePayload {
  const sectionLines = (section: string) => draft.sections.filter((chunk) => chunk.section === section)
    .flatMap(({ content }) => content.split("\n"))
    .map((line) => line.trim().replace(/^(?:[•●▪◦‣]\s*|[-*]\s+)/u, ""))
    .filter(Boolean);
  const categories = draft.skills.categories.length ? draft.skills.categories
    : draft.sections.filter(({ section, id }) => section === "Skills" && id !== "review-skills")
      .map(({ content }) => ({ category: "", items: content.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean) }));
  const existingSkills = new Set(categories.flatMap(({ items }) => items.map((item) => item.trim().toLowerCase())));
  const additions = draft.skills.additions.filter((item) => !existingSkills.has(item.trim().toLowerCase()));
  const canonical = draft.parsedResume;
  return {
    contactInfo: draft.contactInfo,
    summary: draft.summary,
    experience: draft.experience.map(({ role, company, duration, bullets }) =>
      ({ role, company, duration: normalizeRoleDates(duration), bullets: bullets.map(({ text }) => text) })),
    projects: draft.projects.map(({ name, techStack, links, bullets }) =>
      ({ name, techStack, ...(links?.length ? { links } : {}), bullets: bullets.map(({ text }) => text) })),
    skills: additions.length ? [...categories, { category: "Additional skills", items: additions }] : categories,
    education: canonical?.education.map(({ degree, institution, dateRange, grade }) =>
      normalizeRoleDates([degree, institution, dateRange, grade].filter(Boolean).join(" | "))) ?? sectionLines("Education").map(normalizeRoleDates),
    certifications: canonical?.certifications ?? sectionLines("Certifications"),
    activities: sectionLines("Extra-Curricular Activities"),
    achievements: canonical?.achievements ?? sectionLines("Achievements"),
    additionalInformation: sectionLines("Additional Information"),
  };
}
