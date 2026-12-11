import { PDFParse, PasswordException } from "pdf-parse";
import type { ResumeChunk } from "../../../shared/tailor.js";
import { HttpError } from "../api.js";

export type { ResumeChunk } from "../../../shared/tailor.js";

const headings = new Map([
  ["summary", "Summary"],
  ["professional summary", "Summary"],
  ["experience", "Experience"],
  ["work experience", "Work Experience"],
  ["professional experience", "Experience"],
  ["projects", "Projects"],
  ["skills", "Skills"],
  ["technical skills", "Skills"],
  ["education", "Education"],
  ["certifications", "Certifications"],
]);
const maxPages = 15;
const maxTextLength = 40_000;
const maxChunks = 64;
const maxChunkLength = 850;
const minChunkLength = 100;
const overlapLength = 120;
export const resumeBulletMarker = /^(?:[•●▪◦‣]\s*|[-*]\s+|\d{1,3}[.)]\s+)/u;
export const resumeActionStart = /^(?:Achieved|Added|Analyzed|Applied|Assisted|Automated|Built|Collaborated|Configured|Contributed|Coordinated|Created|Deployed|Designed|Developed|Delivered|Documented|Enhanced|Established|Implemented|Improved|Integrated|Introduced|Launched|Led|Leveraged|Maintained|Managed|Migrated|Monitored|Optimized|Organized|Produced|Reduced|Resolved|Reviewed|Shipped|Supported|Tested|Tracked|Used|Utilized|Worked|Wrote)\b/u;
const duration = /(?:\s+[|·–—-]\s+|\s+)\d+(?:\.\d+)?\s+(?:days?|weeks?|months?|years?)$/i;
const repeatedDuration = /(\s+(\d+(?:\.\d+)?\s+(?:days?|weeks?|months?|years?)))\s+\2$/i;
const yearRange = /\b(?:19|20)\d{2}\s*(?:[-‐‑–—−]|to)\s*(?:(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}|present|current)\b/i;
const techStackLine = /^(?:tech(?:nology)? stack|technologies used|tools used|technologies(?=\s*:|$)|stack(?=\s*:|$))\b/i;
const titleWords = /^[\p{Lu}][\p{L}\p{N}+#.'()/&-]*(?:\s+(?:\(?[\p{Lu}\p{N}][\p{L}\p{N}+#.'()/&-]*|and|of|for|at|in|the|with)){1,11}$/u;

export function resumeEntryHeading(line: string, nextLine = "", section = "Resume") {
  if (section === "Summary" || section === "Skills" || section === "Education" || section === "Certifications") return false;
  if (!line || resumeBulletMarker.test(line) || resumeActionStart.test(line) || techStackLine.test(line) ||
      /^(?:[A-Za-z]{3,9}\.?\s+)?(?:19|20)\d{2}\s*(?:[-‐‑–—−]|to)\s*/i.test(line) ||
      /^present$/i.test(line)) return false;
  return /\s+[-–—]\s+|\|/u.test(line) || /\(professional project\)/i.test(line) ||
    techStackLine.test(nextLine) || titleWords.test(line) || (section === "Projects" && duration.test(line));
}

export function resumeEntryBoundary(line: string, nextLine = "", section = "Resume") {
  return yearRange.test(line) || /\bPresent\b/.test(line) || /^present$/i.test(line) || techStackLine.test(line) ||
    (["Resume", "Experience", "Work Experience", "Projects"].includes(section) && /\s+[-–—]\s+|\|/u.test(line)) ||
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
  return collapseProjectHeader(text.trim()).replace(duration, "").trim();
}

function normalizeParagraphs(lines: string[], section: string): string {
  const paragraphs: string[] = [];
  let previous = "";
  let blank = false;
  let inBullet = false;
  let afterEntryBoundary = false;
  const hasEntries = ["Resume", "Experience", "Work Experience", "Projects"].includes(section);
  for (const [index, line] of lines.entries()) {
    if (!line) {
      blank = true;
      continue;
    }
    const text = section === "Projects" && !resumeBulletMarker.test(line) ? collapseProjectHeader(line) : line;
    const marker = resumeBulletMarker.test(text);
    let nextIndex = index + 1;
    while (nextIndex < lines.length && !lines[nextIndex]) nextIndex++;
    const entryBoundary = !marker && (text !== line || resumeEntryBoundary(text, lines[nextIndex], section));
    const newBullet = marker || (!entryBoundary && resumeActionStart.test(text) &&
      (/[.!?][”"')\]]*$/.test(previous) || (hasEntries && (afterEntryBoundary || paragraphs.length === 0))));
    if (paragraphs.length === 0 || newBullet || entryBoundary || (blank && !inBullet)) {
      paragraphs.push((blank && !newBullet && paragraphs.length ? "\n" : "") + text);
      inBullet = newBullet;
    } else {
      const index = paragraphs.length - 1;
      const hyphenWrap = /\S-$/.test(previous) && /^\p{Ll}/u.test(text);
      paragraphs[index] += (hyphenWrap ? "" : " ") + text;
    }
    previous = text;
    afterEntryBoundary = entryBoundary;
    blank = false;
  }
  return paragraphs.join("\n").trim();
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

export function chunkResume(text: string): ResumeChunk[] {
  const lines = text.normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00ad *\n */g, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad]/g, "")
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim());

  const sections: { name: string; lines: string[] }[] = [{ name: "Resume", lines: [] }];
  let section = sections[0];
  for (const line of lines) {
    const separator = line.indexOf(":");
    const label = separator < 0 ? line : line.slice(0, separator).trim();
    const name = headings.get(label.toLowerCase());
    if (name) {
      section = { name, lines: separator < 0 ? [] : [line.slice(separator + 1).trim()] };
      sections.push(section);
    } else {
      section.lines.push(line);
    }
  }

  const chunks = sections.flatMap(({ name, lines: sectionLines }) =>
    chunkText(normalizeParagraphs(sectionLines, name), sections.length === 1 ? overlapLength : 0)
      .map((content) => ({ section: name, content })),
  );

  return chunks.map((chunk, index) => ({ id: "chunk_" + (index + 1), ...chunk }));
}

export async function parseResume(buffer: Buffer): Promise<ResumeChunk[]> {
  if (!buffer.subarray(0, 1024).includes("%PDF-")) {
    throw new HttpError(422, "This file does not contain a valid PDF.");
  }

  const parser = new PDFParse({ data: buffer, isEvalSupported: false, verbosity: 0 });
  let text: string;
  try {
    const extracted = await parser.getText({ first: maxPages, pageJoiner: "" });
    if (extracted.total > maxPages) {
      throw new HttpError(422, "Use a resume PDF with 15 pages or fewer.");
    }
    text = extracted.pages.map((page) => page.text).join("\n\n").trim();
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
