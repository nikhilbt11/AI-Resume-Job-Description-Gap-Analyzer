import type { FinalResumePayload, ResumeSection, ResumeStyleConfig } from "../../contracts/resume-export.js";
import { cleanResumeLine, contactValueKey, resumeUrls, type ContactPart } from "./resume-hygiene.ts";
export type { ContactPart } from "./resume-hygiene.ts";

export const sectionLabels: Record<ResumeSection, string> = {
  summary: "Summary", skills: "Skills", experience: "Experience", projects: "Projects",
  certifications: "Certifications", education: "Education", extras: "Extras",
};
export const defaultSectionOrder: ResumeSection[] = ["summary", "skills", "experience", "projects", "certifications", "education", "extras"];
export const extras = [
  ["activities", "Extra-Curricular Activities"], ["achievements", "Achievements"], ["additionalInformation", "Additional Information"],
] as const;
export const fonts = { Inter: "Inter, Helvetica, Arial, sans-serif", Calibri: "Calibri, Carlito, Arial, sans-serif", Georgia: "Georgia, 'Times New Roman', serif" };
export const densities = {
  compact: { body: 9.5, space: .8, leading: 1.12 },
  standard: { body: 10.5, space: 1, leading: 1.2 },
  comfortable: { body: 11.5, space: 1.2, leading: 1.25 },
};
export const accents = ["#0f172a", "#1e3a8a", "#065f46"] as const;
export const a4 = { width: 595.28, height: 841.89, margin: 43.2 };

export function resumeStyle(config?: ResumeStyleConfig): Required<ResumeStyleConfig> {
  return {
    fontFamily: config?.fontFamily ?? "Inter",
    fontSize: config?.fontSize ?? "standard",
    accentColor: config?.accentColor ?? accents[0],
    sectionOrder: config?.sectionOrder ?? defaultSectionOrder,
    hiddenSections: config?.hiddenSections ?? [],
  };
}

export function visibleSections(config?: ResumeStyleConfig) {
  const { sectionOrder, hiddenSections } = resumeStyle(config);
  return sectionOrder.filter((section) => !hiddenSections.includes(section));
}

export function profileKind(value: string) {
  if (/\bl\s*i\s*n\s*k\s*e\s*d\s*i\s*n\b/iu.test(value)) return "LinkedIn";
  if (/\bg\s*i\s*t\s*h\s*u\s*b\b/iu.test(value)) return "GitHub";
  return undefined;
}

export function contactParts(contact: FinalResumePayload["contactInfo"]): ContactPart[] {
  const values = [contact.phone, contact.email, contact.location].flatMap((text, index) =>
    (index === 0 ? text.split(/\s*\|\s*/) : [text]).map((value) => value.trim()).filter(Boolean));
  const parts = [...values.flatMap((text) => [{ text }]), ...contact.links.flatMap((link) => {
    const value = link.trim();
    if (!value) return [];
    const parts = resumeUrls(value);
    return parts.length ? parts : [{ text: value }];
  })];
  const seen = new Set<string>();
  return parts.filter((part) => {
    const key = contactValueKey(part.text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function cleanBullet(value: string) {
  const text = value.trim().replace(/^(?:(?:[•●▪◦‣\u2022\u2023\u25cf\u25aa\u25e6\u2043\uF06C\uF0EC\uF0B7\uF0D8\uF0A7\uF0FC]\s*|[-*]\s+|\d{1,3}[.)]\s+))+/u, "").trim();
  return cleanResumeLine(text);
}

export function cleanExtra(key: typeof extras[number][0], value: string) {
  return (key === "additionalInformation" ? value.replace(/,+\s*$/, "") : value).trim();
}

function onlyKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function validStyle(value: unknown) {
  if (!record(value) || !onlyKeys(value, ["fontFamily", "fontSize", "accentColor", "sectionOrder", "hiddenSections"])) return false;
  const sections = (items: unknown) => items === undefined || (Array.isArray(items) &&
    items.length <= defaultSectionOrder.length && new Set(items).size === items.length &&
    items.every((item) => defaultSectionOrder.some((section) => section === item)));
  return (value.fontFamily === undefined || (typeof value.fontFamily === "string" && Object.hasOwn(fonts, value.fontFamily))) &&
    (value.fontSize === undefined || (typeof value.fontSize === "string" && Object.hasOwn(densities, value.fontSize))) &&
    (value.accentColor === undefined || accents.some((color) => color === value.accentColor)) &&
    sections(value.sectionOrder) && sections(value.hiddenSections);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, limit = 500): value is string {
  return typeof value === "string" && value.length <= limit && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/u.test(value);
}

function lines(value: unknown, limit = 120, characters = 10_000): value is string[] {
  return Array.isArray(value) && value.length <= limit && value.every((item: unknown) => text(item, characters));
}

function entries(value: unknown, validate: (entry: Record<string, unknown>) => boolean) {
  return Array.isArray(value) && value.length <= 120 &&
    value.every((item: unknown) => record(item) && validate(item));
}

export function resumeValidationError(value: unknown): string | undefined {
  if (!record(value) || !record(value.contactInfo)) return "Provide contactInfo for the finalized resume.";
  if (!onlyKeys(value, ["contactInfo", "summary", "experience", "projects", "skills", "education", "certifications", "activities", "achievements", "additionalInformation", "styleConfig"]) ||
      !onlyKeys(value.contactInfo, ["name", "email", "phone", "location", "links"])) return "The resume has unsupported fields.";
  const { name, email, phone, location, links } = value.contactInfo;
  if (!text(name) || !text(email) || !text(phone) || !text(location) || !lines(links, 24, 2048)) {
    return "contactInfo must contain name, email, phone, location, and a links array.";
  }
  if (!text(value.summary, 40_000)) return "Summary must be plain text.";
  if (!entries(value.experience, ({ role, company, duration, bullets, ...extra }) => Object.keys(extra).length === 0 &&
    text(role) && text(company) && text(duration) && lines(bullets))) {
    return "Experience entries must contain role, company, duration, and a bullets array.";
  }
  if (!entries(value.projects, ({ name: project, duration, techStack, links: projectLinks, bullets, ...extra }) => Object.keys(extra).length === 0 &&
    text(project) && (duration === undefined || text(duration)) && lines(techStack, 120, 500) && (projectLinks === undefined || lines(projectLinks, 24, 2048)) && lines(bullets))) {
    return "Project entries must contain a name, a techStack array, a bullets array, and an optional duration.";
  }
  if (!entries(value.skills, ({ category, items, ...extra }) => Object.keys(extra).length === 0 && text(category) && lines(items, 200, 500))) {
    return "Skill entries must contain category and an items array.";
  }
  for (const key of ["education", "certifications", "activities", "achievements", "additionalInformation"]) {
    if (value[key] !== undefined && !lines(value[key])) {
      return key + " must be an array of plain text entries.";
    }
  }
  if (value.styleConfig !== undefined && !validStyle(value.styleConfig)) return "Choose supported document styles and unique resume sections.";
}

export function isFinalResumePayload(value: unknown): value is FinalResumePayload {
  return resumeValidationError(value) === undefined;
}
