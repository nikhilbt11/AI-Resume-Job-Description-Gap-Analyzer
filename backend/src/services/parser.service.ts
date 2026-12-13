import { PasswordException } from "pdf-parse";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { GoogleGenAI, Type, type Schema } from "@google/genai";
import type { ParsedResume, ResumeChunk } from "../../contracts/tailor.js";
import { HttpError } from "../api.js";
import { cleanResumeLine, datedSection, distinctUrls, normalizeResumeArtifacts, normalizeRoleDates, roleDateRange, resumeUrls } from "./resume-hygiene.js";
export { durationBadge } from "./resume-hygiene.js";

export type { ResumeChunk } from "../../contracts/tailor.js";

const headings = new Map([
  ["summary", "Summary"],
  ["professional summary", "Summary"],
  ["experience", "Experience"],
  ["work experience", "Work Experience"],
  ["professional experience", "Experience"],
  ["employment history", "Experience"],
  ["work history", "Experience"],
  ["career history", "Experience"],
  ["projects", "Projects"],
  ["key projects", "Projects"],
  ["selected projects", "Projects"],
  ["personal projects", "Projects"],
  ["academic projects", "Projects"],
  ["notable projects", "Projects"],
  ["project experience", "Projects"],
  ["skills", "Skills"],
  ["technical skills", "Skills"],
  ["core skills", "Skills"],
  ["core competencies", "Skills"],
  ["tech stack", "Skills"],
  ["technology stack", "Skills"],
  ["tools & technologies", "Skills"],
  ["areas of expertise", "Skills"],
  ["skills & technologies", "Skills"],
  ["technical proficiencies", "Skills"],
  ["education", "Education"],
  ["certifications", "Certifications"],
  ["certification", "Certifications"],
  ["certificate", "Certifications"],
  ["certificates", "Certifications"],
  ["licenses & certifications", "Certifications"],
  ["courses & certifications", "Certifications"],
  ["achievements", "Achievements"],
  ["awards & achievements", "Achievements"],
  ["additional information", "Additional Information"],
  ["extra curricular activities", "Extra-Curricular Activities"],
  ["extracurricular activities", "Extra-Curricular Activities"],
]);
const maxPages = 15;
const maxPdfBytes = 5 * 1024 * 1024;
const standardFontDataUrl = new URL("../../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).href;
const maxTextLength = 40_000;
const maxChunks = 64;
const maxChunkLength = 850;
const minChunkLength = 100;
const overlapLength = 120;
// Common private-use bullets emitted by Word, Canva, and PDF font mappings.
export const resumeBulletMarker = /^(?:[•●▪◦‣\u2022\u2023\u25cf\u25aa\u25e6\u2043\uF06C\uF0EC\uF0B7\uF0D8\uF0A7\uF0FC\uF0D7\uF0A9\uF0B2\uF0B3\uF0B4\uF0B5\uF0B6\uF0B8\uF0B9\uF0BA\uF0BB\uF0BC\uF0BD\uF0BE\uF0BF\uF0C0\uF0C1\uF0C2\uF0C3\uF0C4\uF0C5\uF0C6\uF0C7\uF0C8\uF0C9\uF0CA\uF0CB\uF0CC\uF0CD\uF0CE\uF0CF\uF0D0\uF0D1\uF0D2\uF0D3\uF0D4\uF0D5\uF0D6]\s*|[-*]\s+|\d{1,3}[.)]\s+)/u;
export const resumeActionStart = /^(?:Achieved|Added|Analyzed|Applied|Architected|Assisted|Automated|Built|Collaborated|Configured|Contributed|Coordinated|Created|Deployed|Designed|Developed|Delivered|Documented|Enhanced|Engineered|Established|Followed|Implemented|Improved|Integrated|Introduced|Launched|Led|Leveraged|Maintained|Managed|Migrated|Monitored|Optimized|Organized|Performed|Produced|Reduced|Resolved|Reviewed|Shipped|Spearheaded|Streamlined|Supported|Tested|Tracked|Used|Utilized|Worked|Wrote)\b/iu;
const inlineBullet = new RegExp("(?<=\\.)\\s+(?=" + resumeActionStart.source.slice(1) + ")", "iu");
export const contactEmail = /[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/iu;
export const headerExperience = /\b(?:i\s*t\s+|total\s+|work\s+)?experience\s*:\s*\d+(?:\.\d+)?\s*(?:years?|months?)\b/iu;
export const linkedinLabel = /\bl\s*i\s*n\s*k\s*e\s*d\s*i\s*n\b/iu;
export const githubLabel = /\bg\s*i\s*t\s*h\s*u\s*b\b/iu;
const jobSections = ["Resume", "Experience", "Work Experience", "Projects"];
const duration = /(?:\s+[|·–—-]\s+|\s+)\d+(?:\.\d+)?\s+(?:days?|weeks?|months?|years?)$/i;
const repeatedDuration = /(\s+(\d+(?:\.\d+)?\s+(?:days?|weeks?|months?|years?)))\s+\2$/i;
const legacyYearRange = /\b(?:19|20)\d{2}\s*(?:[-‐‑–—−]|to)\s*(?:(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|current)\b/i;
const techStackLine = /^(?:tech(?:nology)? stack|technologies used|tools used|technologies(?=\s*:|$)|stack(?=\s*:|$))\b/i;
const titleWords = /^[\p{Lu}][\p{L}\p{N}+#.'()/&-]*(?:\s+(?:\(?[\p{Lu}\p{N}][\p{L}\p{N}+#.'()/&-]*|and|of|for|at|in|the|with)){1,11}$/u;
const numberedProject = /^\d{1,2}[.)]\s+[^.!?]{2,100}$/u;
const projectDetailLine = /^(?:tech(?:nology)?\s+used|project\s+link|live\s+demo|repository)\s*:/i;
export const projectEntryLine = /^project\s*:/i;
const structuredEntryField = /^(?:role|company|duration|key\s+contributions?)\s*:/i;

function numberedProjectHeading(line: string, nextLine = "") {
  return numberedProject.test(line) && (techStackLine.test(nextLine) || projectDetailLine.test(nextLine) ||
    resumeBulletMarker.test(nextLine) || resumeActionStart.test(nextLine));
}

export function resumeEntryHeading(line: string, nextLine = "", section = "Resume") {
  if (!jobSections.includes(section)) return false;
  if (section === "Projects" && projectEntryLine.test(line)) return true;
  if (!line || (resumeBulletMarker.test(line) && !(section === "Projects" && numberedProjectHeading(line, nextLine))) || resumeActionStart.test(line) || techStackLine.test(line) ||
      /^(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}\s*(?:[-‐‑–—−]|to)\s*/i.test(line) ||
      /^present$/i.test(line) || (roleDateRange.exec(line)?.index === 0) ||
      resumeUrls(line).some(({ text }) => line.startsWith(text)) || /^links?\s*:/i.test(line)) return false;
  return /\s+[-–—]\s+|\|/u.test(line) || /\(professional project\)/i.test(line) ||
    (section === "Projects" && numberedProjectHeading(line, nextLine)) || techStackLine.test(nextLine) ||
    (section !== "Projects" && roleDateRange.test(nextLine) && /^[\p{Lu}][\p{L}\p{N}+#.'()/&-]{1,39}$/u.test(line)) ||
    (!/[.!?]$/.test(line) && titleWords.test(line)) ||
    (section === "Projects" && (duration.test(line) ||
      (/^[\p{Lu}][\p{L}\p{N}.+-]*[\p{L}\p{N}]$/u.test(line) &&
        (resumeBulletMarker.test(nextLine) || resumeActionStart.test(nextLine) ||
          resumeUrls(nextLine).some(({ text }) => nextLine.startsWith(text))))));
}

export function resumeEntryBoundary(line: string, nextLine = "", section = "Resume") {
  if (structuredEntryField.test(line)) return true;
  return roleDateRange.test(line) || legacyYearRange.test(line) || /\bPresent\b/.test(line) || /^present$/i.test(line) || techStackLine.test(line) ||
    (jobSections.includes(section) && /\s+[-–—]\s+|\|/u.test(line)) ||
    resumeEntryHeading(line, nextLine, section);
}

function collapseProjectHeader(text: string) {
  const textWithoutRepeat = text.replace(repeatedDuration, "$1");
  const title = textWithoutRepeat.replace(duration, "");
  const parts = title.split(/\s+[–—|·-]\s+/).map((part) => part.trim());
  if (parts.length > 1 && parts[0] && parts.every((part) => part.toLowerCase() === parts[0].toLowerCase())) {
    return parts[0] + textWithoutRepeat.slice(title.length);
  }
  return textWithoutRepeat;
}

export function cleanProjectTitle(text: string) {
  return collapseProjectHeader(text.trim()).replace(projectEntryLine, "").replace(duration, "").trim();
}

export function isContactRow(line: string) {
  return contactEmail.test(line) && (line.includes("|") || headerExperience.test(line) || /(?:\+\d[\d ().-]{7,}\d)/.test(line));
}

function supplementaryEntry(line: string, section: string) {
  if (section === "Education") return /^(?:19|20)\d{2}\b/.test(line);
  if (section === "Additional Information") return /^[\p{L}][\p{L} &-]{1,40}:/u.test(line);
  return ["Certifications", "Achievements", "Extra-Curricular Activities"].includes(section) && titleWords.test(line);
}

function normalizeParagraphs(lines: string[], section: string): string {
  const dated = datedSection(section);
  const prepared: string[] = [];
  for (const line of lines) {
    const previous = prepared.at(-1);
    if (dated && previous && !resumeBulletMarker.test(previous) && !resumeActionStart.test(previous) &&
        /^(?:[A-Za-z]{3,9}\.?\s+\d{4}|present|current|ongoing|now)$/i.test(line) && !roleDateRange.test(previous)) {
      const combined = previous + " " + line;
      if (roleDateRange.test(combined)) {
        prepared[prepared.length - 1] = normalizeRoleDates(combined);
        continue;
      }
    }
    prepared.push(dated && !resumeBulletMarker.test(line) && !resumeActionStart.test(line) ? normalizeRoleDates(line) : line);
  }
  const sourceLines = ["Experience", "Work Experience", "Projects"].includes(section)
    ? prepared.flatMap((line) => line.split(inlineBullet)) : prepared;
  const paragraphs: string[] = [];
  let previous = "";
  let blank = false;
  let inBullet = false;
  let afterEntryBoundary = false;
  let afterContact = false;
  const hasEntries = jobSections.includes(section);
  for (const [index, line] of sourceLines.entries()) {
    if (!line) {
      blank = true;
      continue;
    }
    const text = section === "Projects" && !resumeBulletMarker.test(line) ? collapseProjectHeader(line) : line;
    let nextIndex = index + 1;
    while (nextIndex < sourceLines.length && !sourceLines[nextIndex]) nextIndex++;
    const marker = resumeBulletMarker.test(text) && !(section === "Projects" && numberedProjectHeading(text, sourceLines[nextIndex]));
    const contact = (section === "Resume" || section === "Summary") && isContactRow(text);
    const entryBoundary = !marker && (section === "Skills" || section === "Education" || projectDetailLine.test(text) || text !== line || supplementaryEntry(text, section) ||
      resumeUrls(text).some((part) => text === part.text) ||
      resumeEntryBoundary(text, sourceLines[nextIndex], section));
    const newBullet = marker || (!entryBoundary && resumeActionStart.test(text) &&
      (/[.!?][”"')\]]*$/.test(previous) || (hasEntries && (afterEntryBoundary || paragraphs.length === 0))));
    if (paragraphs.length === 0 || newBullet || entryBoundary || contact || afterContact || (blank && !inBullet)) {
      paragraphs.push((blank && !newBullet && paragraphs.length ? "\n" : "") + text);
      inBullet = newBullet;
    } else {
      const index = paragraphs.length - 1;
      const hyphenWrap = /\S-$/.test(previous) && /^\p{Ll}/u.test(text);
      paragraphs[index] += (hyphenWrap ? "" : " ") + text;
    }
    previous = text;
    afterEntryBoundary = entryBoundary;
    afterContact = contact;
    blank = false;
  }
  return paragraphs.map((line) => normalizeResumeArtifacts(
    section === "Additional Information" ? line.replace(/,+\s*$/, "") : line,
  )).join("\n").trim();
}

function chunkText(content: string, overlap: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (content.length - start > maxChunkLength) {
    const limit = Math.min(start + maxChunkLength, content.length - minChunkLength + overlap);
    const paragraphEnd = content.lastIndexOf("\n", limit - 1);
    const wordEnd = content.lastIndexOf(" ", limit - 1);
    const end = paragraphEnd > start && (!overlap || paragraphEnd >= start + 600) ? paragraphEnd
      : wordEnd >= start + 550 ? wordEnd : limit;
    chunks.push(content.slice(start, end).trim());

    const nextStart = end - overlap;
    const safeBoundary = Math.min(end - Math.floor(overlap / 2), content.length - minChunkLength);
    const nextBoundary = content.slice(nextStart, safeBoundary).search(/\s/u);
    start = overlap && nextBoundary >= 0 ? nextStart + nextBoundary + 1 : end;
  }

  const tail = content.slice(start).trim();
  if (tail) {
    const previous = chunks.at(-1);
    if (tail.length < minChunkLength && previous && previous.length + tail.length + 1 <= maxChunkLength && !overlap) {
      chunks[chunks.length - 1] = previous + (content[start] === "\n" ? "\n" : " ") + tail;
    } else {
      chunks.push(tail);
    }
  }
  return chunks;
}

function sectionHeading(line: string) {
  return headings.get(line.split(":", 1)[0].replace(/\s*:\s*$/, "").trim().toLowerCase().replace(/[-‐‑–]+/g, " ").replace(/\s+/g, " "));
}

const skillCategoryLine = /^[\p{L}][\p{L}\p{N} &/+.-]{0,39}:\s*[^:]+$/u;
const technicalListLine = /^(?=.*(?:[,|;].*){1,})(?!.*[.!?]\s*$)(?:[\p{L}\p{N}+#./&(),;|\\' -]+)$/u;
const dateRangeLine = (line: string) => roleDateRange.test(line) ||
  /\b(?:19|20)\d{2}\s*(?:[-‐‑–—]|to)\s*(?:(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|current|ongoing|now)\b/i.test(line);
const projectMarkerLine = /^(?:\d{1,2}[.)]\s+|(?:tech(?:nology)?\s+used|project\s+link|live\s+demo|repository)\s*:)/i;
type ParsedSection = { name: string; lines: string[]; inferred?: boolean };

function implicitSections(section: ParsedSection): ParsedSection[] {
  if (!(["Resume", "Summary"].includes(section.name))) return [section];
  const source = section.lines;
  const blocks: { name: "Skills" | "Experience" | "Projects"; indexes: number[] }[] = [];
  const used = new Set<number>();
  for (let index = 0; index < source.length;) {
    if (!skillCategoryLine.test(source[index])) { index++; continue; }
    const indexes: number[] = [];
    let cursor = index;
    while (cursor < source.length && (!source[cursor] || skillCategoryLine.test(source[cursor]))) {
      if (source[cursor]) indexes.push(cursor);
      cursor++;
    }
    if (indexes.length >= 2) {
      blocks.push({ name: "Skills", indexes });
      indexes.forEach((item) => used.add(item));
    }
    index = cursor;
  }

  if (section.name === "Resume") {
    for (let index = 0; index < source.length;) {
      if (used.has(index) || !technicalListLine.test(source[index])) { index++; continue; }
      const indexes: number[] = [];
      let cursor = index;
      while (cursor < source.length && (!source[cursor] || technicalListLine.test(source[cursor]))) {
        if (source[cursor] && !used.has(cursor)) indexes.push(cursor);
        cursor++;
      }
      if (indexes.length >= 2 && indexes.every((item) => source[item].length <= 120)) {
        blocks.push({ name: "Skills", indexes });
        indexes.forEach((item) => used.add(item));
      }
      index = cursor;
    }
  }

  if (section.name === "Resume") {
    for (let index = 0; index < source.length; index++) {
      const titleFollowedByProjectDetail = titleWords.test(source[index]) && projectDetailLine.test(source[index + 1] ?? "");
      if (used.has(index) || !source[index] || (!dateRangeLine(source[index]) && !projectMarkerLine.test(source[index]) && !titleFollowedByProjectDetail)) continue;
      const project = projectMarkerLine.test(source[index]) || titleFollowedByProjectDetail;
      const indexes = project
        ? (titleFollowedByProjectDetail ? [index] : (index > 0 && source[index - 1] && !used.has(index - 1) ? [index - 1, index] : [index]))
        : (index > 0 && source[index - 1] && !used.has(index - 1) && !resumeBulletMarker.test(source[index - 1]) ? [index - 1, index] : [index]);
      let cursor = index + 1;
      while (cursor < source.length && (resumeBulletMarker.test(source[cursor]) || resumeActionStart.test(source[cursor]) ||
        projectDetailLine.test(source[cursor]) || !source[cursor])) {
        if (source[cursor]) indexes.push(cursor);
        cursor++;
      }
      if (indexes.some((item) => resumeActionStart.test(source[item]) || resumeBulletMarker.test(source[item]))) {
        blocks.push({ name: project ? "Projects" : "Experience", indexes });
        indexes.forEach((item) => used.add(item));
        index = cursor - 1;
      }
    }
  }

  if (!blocks.length) return [section];
  const byStart = new Map<number, { name: string; indexes: number[] }>();
  for (const block of blocks) byStart.set(Math.min(...block.indexes), block);
  const output: ParsedSection[] = [];
  let current: ParsedSection | undefined;
  for (let index = 0; index < source.length; index++) {
    const block = byStart.get(index);
    if (block) {
      if (current?.lines.length) output.push(current);
      current = undefined;
      output.push({ name: block.name, lines: block.indexes.map((item) => source[item]).filter(Boolean), inferred: true });
    } else if (!used.has(index)) {
      current ??= { name: section.name, lines: [], inferred: section.inferred };
      current.lines.push(source[index]);
    }
  }
  if (current?.lines.length) output.push(current);
  return output;
}

function splitEmbeddedProjects(section: ParsedSection): ParsedSection[] {
  if (!["Experience", "Work Experience"].includes(section.name) || !section.lines.some((line) => projectEntryLine.test(line))) {
    return [section];
  }
  const experience: string[] = [];
  const projects: string[] = [];
  let inProject = false;
  for (const line of section.lines) {
    if (projectEntryLine.test(line)) inProject = true;
    (inProject ? projects : experience).push(line);
  }
  return [
    ...(experience.length ? [{ ...section, lines: experience }] : []),
    ...(projects.length ? [{ name: "Projects", lines: projects, inferred: true }] : []),
  ];
}

export function chunkResume(text: string): ResumeChunk[] {
  const lines = text.normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00ad *\n */g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad]/g, "")
    .split("\n")
    .flatMap((line) => {
      if (!line.trim()) return [""];
      const clean = cleanResumeLine(line.replace(/[^\S\n\t]+/g, " "));
      return clean ? [clean] : [];
    });

  const sections: ParsedSection[] = [{ name: "Resume", lines: [] }];
  let section = sections[0];
  for (const raw of lines) {
    const line = raw.replace(/\s*\t\s*/g, section.name === "Skills" ? " | " : " ");
    const separator = line.indexOf(":");
    // "Tech Stack" is a skills heading only at document level. Inside a project
    // it is entry metadata and must stay with that project in the fallback path.
    const name = section.name === "Projects" && (techStackLine.test(raw) || projectDetailLine.test(raw))
      ? undefined : sectionHeading(raw);
    if (name && name === section.name) {
      if (separator >= 0) section.lines.push(line.slice(separator + 1).trim());
    } else if (name) {
      section = { name, lines: separator < 0 ? [] : [line.slice(separator + 1).trim()] };
      sections.push(section);
    } else {
      section.lines.push(line);
    }
  }

  const inferred = sections.flatMap(implicitSections).flatMap(splitEmbeddedProjects);
  const chunks = inferred.flatMap(({ name, lines: sectionLines, inferred: wasInferred }) =>
    chunkText(normalizeParagraphs(sectionLines, name), sections.length === 1 ? overlapLength : 0)
      .map((content) => ({ section: name, content, ...(wasInferred ? { inferred: true } : {}) })),
  );

  return chunks.map((chunk, index) => ({ id: "chunk_" + (index + 1), ...chunk }));
}

export function unheadedSummary(chunks: ResumeChunk[]) {
  if (chunks.some(({ section }) => section === "Summary")) return undefined;
  for (const { id, section, content } of chunks) {
    if (section !== "Resume") break;
    const lines = content.split("\n");
    const contact = lines.findIndex(isContactRow);
    if (contact < 0) continue;
    let start = lines.slice(0, contact + 1).join("\n").length + 1;
    for (const line of lines.slice(contact + 1)) {
      if (!line.trim()) { start += line.length + 1; continue; }
      if (line.length >= 40 && !resumeEntryHeading(line, "", section) && !resumeBulletMarker.test(line)) {
        return { line, source: { chunkId: id, start, end: start + line.length } };
      }
      break;
    }
  }
  return undefined;
}

function attachProjectLinks(text: string, urls: string[]) {
  const lines = text.split("\n");
  let section = "Resume";
  const titles = lines.flatMap((line, index) => {
    section = sectionHeading(line) ?? section;
    const label = line.replace(/\s+/g, " ").trim();
    return section === "Projects" && !sectionHeading(line) && resumeEntryHeading(label, lines[index + 1]?.trim(), section)
      ? [{ index, label }] : [];
  });
  const attachments = new Map<number, string[]>();
  const printed = new Set(resumeUrls(text).map(({ url }) => url));
  for (const url of urls) {
    if (printed.has(url)) continue;
    const parsed = URL.parse(url);
    if (!parsed) continue;
    const domain = parsed.hostname.replace(/^www\./i, "").split(".").slice(0, -1).join("-");
    const projectPath = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "";
    const tokens = [domain, projectPath].flatMap((value) => value.toLowerCase().split(/[^a-z0-9]+/)).filter((value) =>
      value.length >= 4 && !/^(?:github|gitlab|linkedin|example|vercel|netlify|live|demo|projects?|home|index|website|source)$/.test(value));
    const matching = titles.filter(({ label }) => label.toLowerCase().split(/[^a-z0-9]+/).some((part) => tokens.includes(part)));
    if (matching.length !== 1) continue;
    const { index } = matching[0];
    attachments.set(index, [...(attachments.get(index) ?? []), url]);
  }
  return lines.flatMap((line, index) => [line, ...new Set(attachments.get(index))]).join("\n");
}

const parsedResumeSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    contact: { type: Type.OBJECT, properties: {
      fullName: { type: Type.STRING }, headline: { type: Type.STRING }, email: { type: Type.STRING },
      phone: { type: Type.STRING }, location: { type: Type.STRING }, links: { type: Type.ARRAY, items: {
        type: Type.OBJECT, properties: { label: { type: Type.STRING }, url: { type: Type.STRING } }, required: ["label", "url"],
      } },
    }, required: ["fullName", "headline", "email", "phone", "location", "links"] },
    summary: { type: Type.STRING },
    skills: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      category: { type: Type.STRING }, items: { type: Type.ARRAY, items: { type: Type.STRING } },
    }, required: ["category", "items"] } },
    experience: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      title: { type: Type.STRING }, company: { type: Type.STRING }, location: { type: Type.STRING }, dateRange: { type: Type.STRING },
      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
    }, required: ["title", "company", "location", "dateRange", "bullets"] } },
    projects: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      name: { type: Type.STRING }, role: { type: Type.STRING }, url: { type: Type.STRING }, techStack: { type: Type.ARRAY, items: { type: Type.STRING } },
      bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
    }, required: ["name", "role", "url", "techStack", "bullets"] } },
    education: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: {
      degree: { type: Type.STRING }, institution: { type: Type.STRING }, dateRange: { type: Type.STRING }, grade: { type: Type.STRING },
    }, required: ["degree", "institution", "dateRange", "grade"] } },
    certifications: { type: Type.ARRAY, items: { type: Type.STRING } },
    achievements: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ["contact", "summary", "skills", "experience", "projects", "education", "certifications", "achievements"],
};

const parserInstruction = `You are a universal resume extraction engine. Return only the supplied JSON schema.
Extract 100% of every entry, date, link, and bullet VERBATIM from the source text. Never invent, infer, summarize, correct, combine, or omit source facts. Empty strings and empty arrays are required when data is absent. Preserve source order. Custom headings, missing headings, columns, and unconventional layouts do not change the canonical destinations. Summary prose must never be placed in skills. Experience bullets must never be placed in projects. Education rows must never be placed in certifications. Contact links must be paired with the matching contact entry; project links must be paired with the matching project. The supplied PDF annotation URLs are authoritative hyperlink destinations and may be paired by nearby label, project name, domain, or source position. Do not output a URL that is not printed in the source or supplied annotations.`;

function emptyParsedResume(): ParsedResume {
  return { contact: { fullName: "", headline: "", email: "", phone: "", location: "", links: [] }, summary: "", skills: [], experience: [], projects: [], education: [], certifications: [], achievements: [] };
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function validateParsedResume(value: unknown): value is ParsedResume {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  const contact = v.contact as Record<string, unknown> | undefined;
  if (!contact || !["fullName", "headline", "email", "phone", "location"].every((key) => typeof contact[key] === "string") ||
      !Array.isArray(contact.links) || !contact.links.every((link) => {
        const item = link as Record<string, unknown>;
        return item && typeof item.label === "string" && typeof item.url === "string";
      })) return false;
  if (typeof v.summary !== "string" || !isStringList(v.certifications) || !isStringList(v.achievements)) return false;
  if (!Array.isArray(v.skills) || !v.skills.every((item) => {
    const group = item as Record<string, unknown>;
    return group && typeof group.category === "string" && isStringList(group.items);
  })) return false;
  for (const key of ["experience", "projects", "education"] as const) if (!Array.isArray(v[key])) return false;
  if (!(v.experience as unknown[]).every((item) => {
    const entry = item as Record<string, unknown>;
    return entry && ["title", "company", "location", "dateRange"].every((key) => typeof entry[key] === "string") && isStringList(entry.bullets);
  })) return false;
  if (!(v.projects as unknown[]).every((item) => {
    const entry = item as Record<string, unknown>;
    return entry && ["name", "role", "url"].every((key) => typeof entry[key] === "string") && isStringList(entry.techStack) && isStringList(entry.bullets);
  })) return false;
  return (v.education as unknown[]).every((item) => {
    const entry = item as Record<string, unknown>;
    return entry && ["degree", "institution", "dateRange", "grade"].every((key) => typeof entry[key] === "string");
  });
}

function canonicalText(resume: ParsedResume): string {
  const values: string[] = [];
  const collect = (value: unknown) => {
    if (typeof value === "string") values.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") Object.values(value).forEach(collect);
  };
  collect(resume);
  return values.join(" ").replace(/\\s+/g, " ").toLowerCase();
}

function validateSourceCoverage(source: string, resume: ParsedResume, annotationUrls: string[]): boolean {
  const output = canonicalText(resume).replace(/[^\p{L}\p{N}]+/gu, "");
  const sourceLines = source.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[â€¢â—â–ªâ—¦â€£\u2022\u2023\u25cf\u25aa\u25e6\u2043]|[-*]|\d+[.)])\s*/u, "").trim())
    .filter((line) => line.length >= 8 && !/^https?:\/\//i.test(line));
  const meaningful = sourceLines.filter((line) => !contactEmail.test(line) &&
    !/(?:linkedin|github|portfolio|phone|mobile|\+?\d[\d ().-]{7,}\d)/i.test(line) &&
    !(/^[A-Z][A-Z\s&/-]{2,40}$/.test(line) && !/[.!?]/.test(line)));
  const covered = meaningful.filter((line) => {
    const words = line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const present = words.filter((word) => word.length > 2 && output.includes(word.replace(/[^\p{L}\p{N}]/gu, ""))).length;
    return words.length > 0 && present / words.length >= .5;
  }).length;
  const bulletCount = source.split(/\r?\n/).filter((line) => resumeBulletMarker.test(line.trim())).length;
  const parsedBulletCount = [...resume.experience, ...resume.projects].reduce((sum, entry) => sum + entry.bullets.length, 0);
  const annotationCovered = annotationUrls.every((url) => {
    const key = url.toLowerCase().replace(/\/$/, "").replace(/[^\p{L}\p{N}]+/gu, "");
    return output.includes(key);
  });
  const ok = covered >= Math.max(0, Math.ceil(meaningful.length * .75)) && parsedBulletCount >= bulletCount && annotationCovered;
  return ok;
}

export function parsedResumeChunks(resume: ParsedResume): ResumeChunk[] {
  const sections: [string, string][] = [];
  const contact = [resume.contact.fullName, resume.contact.headline, resume.contact.email, resume.contact.phone, resume.contact.location,
    ...resume.contact.links.map(({ label, url }) => [label, url].filter(Boolean).join(": "))].filter(Boolean).join(" | ");
  if (contact) sections.push(["Resume", contact]);
  if (resume.summary) sections.push(["Summary", resume.summary]);
  if (resume.skills.length) sections.push(["Skills", resume.skills.map(({ category, items }) => `${category}: ${items.join(", ")}`).join("\n")]);
  if (resume.experience.length) sections.push(["Experience", resume.experience.map(({ title, company, location, dateRange, bullets }) =>
    [[title, company, location].filter(Boolean).join(" | "), dateRange, ...bullets.map((bullet) => "\u2022 " + bullet)].filter(Boolean).join("\n")).join("\n")]);
  if (resume.projects.length) sections.push(["Projects", resume.projects.map(({ name, role, url, techStack, bullets }) =>
    [[name, role].filter(Boolean).join(" | "), url, techStack.length ? "Tech Stack: " + techStack.join(", ") : "", ...bullets.map((bullet) => "\u2022 " + bullet)].filter(Boolean).join("\n")).join("\n")]);
  if (resume.education.length) sections.push(["Education", resume.education.map(({ degree, institution, dateRange, grade }) => [degree, institution, dateRange, grade].filter(Boolean).join(" | ")).join("\n")]);
  if (resume.certifications.length) sections.push(["Certifications", resume.certifications.join("\n")]);
  if (resume.achievements.length) sections.push(["Achievements", resume.achievements.join("\n")]);
  return sections.map(([section, content], index) => ({ id: "chunk_" + (index + 1), section, content }));
}

type PdfExtraction = { text: string; urls: string[] };

type PdfTextItem = { str: string; transform: number[]; width?: number; height?: number };

function cleanAnnotationUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = URL.parse(value.trim());
  if (!parsed || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return undefined;
  const segments = parsed.pathname.split("/").filter(Boolean);
  while (segments.length > 1 && segments.at(-1)?.toLowerCase() === segments.at(-2)?.toLowerCase()) segments.pop();
  parsed.pathname = "/" + segments.join("/") + (segments.length ? "" : "");
  parsed.hash = "";
  return parsed.href;
}

function uniqueAnnotationUrls(values: unknown[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];
  for (const value of values) {
    const url = cleanAnnotationUrl(value);
    if (!url) continue;
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(url);
  }
  return output;
}

function fallbackTextWithLinks(text: string, urls: string[]) {
  let output = text;
  for (const url of urls) {
    const parsed = URL.parse(url);
    const printed = resumeUrls(output).some(({ url: existing }) =>
      existing?.replace(/\/$/, "").toLowerCase() === url.replace(/\/$/, "").toLowerCase());
    if (printed || !parsed) continue;
    const host = parsed.hostname.replace(/^www\./i, "");
    const label = /linkedin\.com/i.test(host) ? /\blinkedin\b(?!\.com)/i :
      /github\.com/i.test(host) ? /\bgithub\b(?!\.com)/i : /\b(?:demo|live|repository|source|portfolio|website|project\s+link)\b/i;
    if (label.test(output)) output = output.replace(label, (match) => /linkedin|github/i.test(match) ? match + " | " + url : url);
  }
  return output;
}

function pageColumns(items: PdfTextItem[], pageWidth: number): PdfTextItem[][] {
  const valid = items.filter((item) => item.str.trim() && Number.isFinite(item.transform?.[4]) && Number.isFinite(item.transform?.[5]));
  if (valid.length < 8) return [valid];
  const starts = [...new Set(valid.map((item) => Math.round(item.transform[4])))]
    .sort((a, b) => a - b);
  const candidates: { split: number; gap: number; left: PdfTextItem[]; right: PdfTextItem[] }[] = [];
  for (let index = 0; index < starts.length - 1; index++) {
    const gap = starts[index + 1] - starts[index];
    const split = (starts[index] + starts[index + 1]) / 2;
    if (gap < Math.max(28, pageWidth * .07) || split < pageWidth * .15 || split > pageWidth * .85) continue;
    const left = valid.filter((item) => item.transform[4] + (item.width ?? 0) <= split);
    const right = valid.filter((item) => item.transform[4] >= split);
    const crossing = valid.length - left.length - right.length;
    if (!crossing && left.length >= valid.length * .12 && right.length >= valid.length * .12) candidates.push({ split, gap, left, right });
  }
  const selected = candidates.sort((a, b) => b.gap - a.gap)[0];
  return selected ? [selected.left, selected.right] : [valid];
}

function orderedPageText(items: PdfTextItem[], pageWidth: number): string {
  const columns = pageColumns(items, pageWidth);
  return columns.map((column) => {
    const rows: PdfTextItem[][] = [];
    for (const item of [...column].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])) {
      const row = rows.find((candidate) => Math.abs(candidate[0].transform[5] - item.transform[5]) <= 3.5);
      if (row) row.push(item);
      else rows.push([item]);
    }
    return rows.map((row) => row.sort((a, b) => a.transform[4] - b.transform[4])
      .map((item) => item.str.trim()).filter(Boolean).join(" ")).join("\n");
  }).filter(Boolean).join("\n\n");
}

async function extractPdf(buffer: Buffer): Promise<PdfExtraction> {
  if (buffer.length > maxPdfBytes) throw new HttpError(413, "The resume PDF exceeds 5 MB.");
  if (!buffer.subarray(0, 1024).includes("%PDF-")) {
    throw new HttpError(422, "This file does not contain a valid PDF.");
  }

  let text = "";
  let urls: string[] = [];
  let document: Awaited<ReturnType<typeof getDocument>["promise"]> | undefined;
  try {
    const loading = getDocument({ data: new Uint8Array(buffer), standardFontDataUrl });
    document = await loading.promise;
    if (document.numPages > maxPages) {
      throw new HttpError(422, "Use a resume PDF with 15 pages or fewer.");
    }
    const pageTexts: string[] = [];
    const annotationValues: unknown[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const [content, annotations] = await Promise.all([page.getTextContent({ includeMarkedContent: false }), page.getAnnotations()]);
      const items = content.items as unknown as PdfTextItem[];
      pageTexts.push(orderedPageText(items, page.view[2]));
      annotationValues.push(...annotations.flatMap((annotation) => [annotation.url, annotation.unsafeUrl]));
      page.cleanup();
    }
    // Keep raw text immutable. Annotation destinations are sent separately;
    // regex-injecting them can corrupt ordinary words and existing URLs.
    text = pageTexts.join("\n\n").trim();
    urls = uniqueAnnotationUrls(annotationValues);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof PasswordException || /password|encrypted/i.test(error instanceof Error ? error.message : "")) {
      throw new HttpError(422, "This PDF is password-protected. Upload an unlocked copy.");
    }
    throw new HttpError(422, "The PDF could not be read. Try exporting it as a new PDF.");
  } finally {
    await document?.destroy();
  }

  if (text.length > maxTextLength) {
    throw new HttpError(422, "The PDF contains too much text for one resume scan.");
  }
  const chunks = chunkResume(text);
  if (chunks.length > maxChunks) {
    throw new HttpError(422, "The PDF contains too many sections for one resume scan.");
  }
  if (!chunks.some(({ content }) => /[\p{L}\p{N}]/u.test(content))) {
    throw new HttpError(422, "No readable text was found. Upload a PDF with selectable text.");
  }
  return { text, urls };
}

export type ParsedResumeDocument = { parsedResume?: ParsedResume; chunks: ResumeChunk[] };

export async function parseResumeDocument(buffer: Buffer, apiKey?: string, signal?: AbortSignal): Promise<ParsedResumeDocument> {
  const extracted = await extractPdf(buffer);
  const fallback = () => ({ chunks: chunkResume(fallbackTextWithLinks(extracted.text, extracted.urls)) });
  if (!apiKey?.trim()) return fallback();
  try {
    const client = new GoogleGenAI({ apiKey: apiKey.trim(), httpOptions: { timeout: 30_000, retryOptions: { attempts: 1 } } });
    const response = await client.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: JSON.stringify({ rawText: extracted.text, hyperlinkAnnotations: extracted.urls }),
      config: { systemInstruction: parserInstruction, temperature: 0, responseMimeType: "application/json", responseSchema: parsedResumeSchema, maxOutputTokens: 24_576, abortSignal: signal },
    });
    const value: unknown = JSON.parse(response.text ?? "");
    if (!validateParsedResume(value) || !validateSourceCoverage(extracted.text, value, extracted.urls)) {
      throw new HttpError(502, "The resume could not be safely structured. Please retry the upload.");
    }
    return { parsedResume: value, chunks: parsedResumeChunks(value) };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof HttpError) throw error;
    console.error("[parser] Structured Gemini extraction failed", error instanceof Error ? error.name : "UnknownError");
    throw new HttpError(502, "The resume could not be safely structured. Please retry the upload.");
  }
}

export async function parseResume(buffer: Buffer, apiKey?: string, signal?: AbortSignal): Promise<ResumeChunk[]> {
  return (await parseResumeDocument(buffer, apiKey, signal)).chunks;
}
