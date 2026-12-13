import { PDFParse, PasswordException } from "pdf-parse";
import type { ResumeChunk } from "../../contracts/tailor.js";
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
const maxTextLength = 40_000;
const maxChunks = 64;
const maxChunkLength = 850;
const minChunkLength = 100;
const overlapLength = 120;
export const resumeBulletMarker = /^(?:[•●▪◦‣\u2022\u2023\u25cf\u25aa\u25e6\u2043]\s*|[-*]\s+|\d{1,3}[.)]\s+)/u;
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
    const name = sectionHeading(raw);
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

export async function parseResume(buffer: Buffer): Promise<ResumeChunk[]> {
  if (!buffer.subarray(0, 1024).includes("%PDF-")) {
    throw new HttpError(422, "This file does not contain a valid PDF.");
  }

  const parser = new PDFParse({ data: buffer, isEvalSupported: false, verbosity: 0 });
  let text: string;
  try {
    const extracted = await parser.getText({ first: maxPages, pageJoiner: "", parseHyperlinks: true, cellThreshold: 75 });
    if (extracted.total > maxPages) {
      throw new HttpError(422, "Use a resume PDF with 15 pages or fewer.");
    }
    text = extracted.pages.map((page) => page.text).join("\n\n").trim();
    text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+(?:\([^\s)]*\)[^\s)]*)?)\)/gi,
      (_match, label: string, target: string) => {
        if (!resumeUrls(target).length) return label;
        if (resumeUrls(label).some(({ url }) => url === URL.parse(target)?.href) || /^(?:l\s*i\s*n\s*k\s*e\s*d\s*i\s*n|g\s*i\s*t\s*h\s*u\s*b|demo|live demo|repository|source code|website|link)$/i.test(label.trim())) {
          return resumeUrls(label).length ? label : target;
        }
        return label + " | " + target;
      });
    const annotations = await parser.getInfo({ first: maxPages, parsePageInfo: true }).catch(() => undefined);
    const header = text.split("\n").slice(0, 12).find((line) => isContactRow(cleanResumeLine(line)));
    if (header && (linkedinLabel.test(header) || githubLabel.test(header))) {
      // Some PDFs print spaced social labels and store the destinations only as annotations.
      const profiles = annotations?.pages.find(({ pageNumber }) => pageNumber === 1)?.links ?? [];
      const urls = profiles.flatMap(({ url }) => {
        const parsed = URL.parse(url);
        if (parsed?.protocol !== "https:" && parsed?.protocol !== "http:") return [];
        if (parsed.username || parsed.password || parsed.pathname === "/") return [];
        const host = parsed.hostname.replace(/^www\./, "");
        const printed = host === "linkedin.com" ? linkedinLabel : host === "github.com" ? githubLabel : null;
        return printed?.test(header) && !resumeUrls(header).some(({ url }) => URL.parse(url ?? "")?.hostname.replace(/^www\./, "") === host) ? [parsed.href] : [];
      });
      if (urls.length) text = text.replace(header, (line) => line + " | " + [...new Set(urls)].join(" | "));
    }
    text = attachProjectLinks(text, distinctUrls(annotations?.pages.flatMap(({ links }) => links.map(({ url }) => url)).join("\n") ?? ""));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof PasswordException) {
      throw new HttpError(422, "This PDF is password-protected. Upload an unlocked copy.");
    }
    throw new HttpError(422, "The PDF could not be read. Try exporting it as a new PDF.");
  } finally {
    await parser.destroy();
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
  return chunks;
}
