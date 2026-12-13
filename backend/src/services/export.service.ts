import { createRequire } from "node:module";
import { BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import PDFDocument from "pdfkit";
import { cleanResumeLine, normalizeRoleDates, urlParts } from "./resume-hygiene.js";
import { cleanProjectTitle } from "./parser.service.js";
import type { FinalResumePayload, ResumeFontFamily } from "../../contracts/resume-export.js";
import type { ParsedResume, ResumeChunk } from "../../contracts/tailor.js";
import { a4, cleanBullet, cleanExtra, contactParts, densities, extras, resumeStyle, sectionLabels, visibleSections, type ContactPart } from "./resume-layout.js";

type LineKind = "name" | "contact" | "heading" | "title" | "detail" | "text" | "bullet";
type ResumeLine = { kind: LineKind; section: string; text: string; parts?: ContactPart[]; label?: string };

const spacingBefore: Record<LineKind, number> = { name: 0, contact: 0, heading: 9, title: 4, detail: 0, text: 0, bullet: 0 };
const spacingAfter: Record<LineKind, number> = { name: 4, contact: 2, heading: 4, title: 1, detail: 2, text: 4, bullet: 2 };
const isBold = (kind: LineKind) => kind === "name" || kind === "heading" || kind === "title";
const ink = "17202C";
const muted = "495464";
const require = createRequire(import.meta.url);
const unicodeFonts = [
  require.resolve("@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf"),
  require.resolve("@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf"),
];
const pdfFonts: Record<ResumeFontFamily, string[]> = {
  Inter: ["Helvetica", "Helvetica-Bold"],
  Calibri: [
    require.resolve("@fontsource/carlito/files/carlito-latin-400-normal.woff"),
    require.resolve("@fontsource/carlito/files/carlito-latin-700-normal.woff"),
  ],
  Georgia: ["Times-Roman", "Times-Bold"],
};
const standardText = /^[\u0009\u000A\u000D\u0020-\u007E\u00A0-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013-\u2014\u2018-\u201A\u201C-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]*$/u;

function documentLines(input: FinalResumePayload | ParsedResume): ResumeLine[] {
  const resume = exportPayload(input);
  const lines: ResumeLine[] = [];
  let section = "Resume";
  function add(kind: LineKind, text: string, label?: string) {
    const content = kind === "bullet" ? cleanBullet(text) : text.split(/\r?\n/).map(cleanResumeLine).filter(Boolean).join("\n");
    if (content) lines.push({ kind, text: content, section, label });
  }
  function start(label: string) {
    section = label;
    add("heading", label.toUpperCase());
  }

  add("name", resume.contactInfo.name);
  const parts = contactParts(resume.contactInfo);
  if (parts.length) lines.push({ kind: "contact", section, text: parts.map(({ text }) => text).join(" | "), parts });
  for (const id of visibleSections(resume.styleConfig)) {
    const label = sectionLabels[id];
    switch (id) {
      case "summary":
        if (resume.summary.trim()) { start(label); add("text", resume.summary); }
        break;
      case "skills": {
        const groups = resume.skills.filter(({ items }) => items.some((item) => item.trim()));
        if (!groups.length) break;
        start(label);
        for (const { category, items } of groups) {
          const list = items.map((item) => item.trim()).filter(Boolean).join(", ");
          add("text", category.trim() ? category.trim() + ": " + list : list);
        }
        break;
      }
      case "experience": {
        const jobs = resume.experience.filter(({ role, company, duration, bullets }) =>
          [role, company, duration].some((value) => value.trim()) || bullets.some(cleanBullet));
        if (!jobs.length) break;
        start(label);
        for (const { role, company, duration, bullets } of jobs) {
          add("title", [role.trim(), company.trim()].filter(Boolean).join(" | "));
          add("detail", normalizeRoleDates(duration));
          bullets.forEach((bullet) => add("bullet", bullet));
        }
        break;
      }
      case "projects": {
        const projects = resume.projects.filter(({ name, duration, techStack, links, bullets }) =>
          [name, duration ?? "", ...techStack, ...(links ?? [])].some((value) => value.trim()) || bullets.some(cleanBullet));
        if (!projects.length) break;
        start(label);
        for (const { name, duration, techStack, links, bullets } of projects) {
          add("title", cleanProjectTitle(name));
          add("detail", normalizeRoleDates(duration ?? ""));
          links?.forEach((link) => add("detail", link));
          add("detail", techStack.map((item) => item.trim()).filter(Boolean).join(", "), "Tech Stack:");
          bullets.forEach((bullet) => add("bullet", bullet));
        }
        break;
      }
      case "certifications":
      case "education":
        if (!resume[id]?.some((value) => value.trim())) break;
        start(label);
        resume[id]?.forEach((entry) => add("text", id === "education" ? normalizeRoleDates(entry) : entry));
        break;
      case "extras":
        for (const [key, heading] of extras) {
          const entries = resume[key]?.map((value) => cleanExtra(key, value)).filter(Boolean);
          if (!entries?.length) continue;
          start(heading);
          entries.forEach((entry) => add("text", entry));
        }
        break;
    }
  }
  return lines;
}

function exportPayload(resume: FinalResumePayload | ParsedResume): FinalResumePayload {
  if ("contactInfo" in resume) return resume;
  return {
    contactInfo: {
      name: resume.contact.fullName, email: resume.contact.email, phone: resume.contact.phone, location: resume.contact.location,
      links: resume.contact.links.map(({ url }) => url),
    },
    summary: resume.summary,
    skills: resume.skills,
    experience: resume.experience.map(({ title, company, dateRange, bullets }) => ({ role: title, company, duration: dateRange, bullets })),
    projects: resume.projects.map(({ name, url, techStack, bullets }) => ({ name, links: url ? [url] : [], techStack, bullets })),
    education: resume.education.map(({ degree, institution, dateRange, grade }) => [degree, institution, dateRange, grade].filter(Boolean).join(" | ")),
    certifications: resume.certifications,
    achievements: resume.achievements,
  };
}

export function resumeDocumentChunks(resume: FinalResumePayload | ParsedResume): ResumeChunk[] {
  resume = exportPayload(resume);
  const groups = new Map<string, string[]>();
  for (const { kind, section, text, label } of documentLines(resume)) {
    if (kind === "heading") continue;
    const lines = groups.get(section) ?? [];
    const value = kind === "bullet" ? "• " + text : label ? label + " " + text : text;
    lines.push(value.replace(kind === "bullet" ? /\s*\r?\n\s*/g : /\r\n/g, kind === "bullet" ? " " : "\n"));
    groups.set(section, lines);
  }
  return [...groups].map(([section, lines], index) => ({ id: "draft-" + index, section, content: lines.join("\n") }));
}

function layout(input: FinalResumePayload | ParsedResume) {
  const resume = exportPayload(input);
  const style = resumeStyle(resume.styleConfig);
  const density = densities[style.fontSize];
  return {
    style,
    density,
    fontSize: (kind: LineKind) => kind === "name" ? density.body + 5.5 : kind === "contact" || kind === "detail"
      ? density.body - .5 : kind === "heading" ? density.body + .5 : density.body,
    color: (kind: LineKind) => kind === "name" || kind === "heading" ? style.accentColor
      : "#" + (kind === "contact" || kind === "detail" ? muted : ink),
  };
}

export function generateDocxBuffer(input: FinalResumePayload | ParsedResume): Promise<Buffer> {
  const resume = exportPayload(input);
  const { style, density, fontSize, color } = layout(resume);
  const twips = (points: number) => Math.round(points * 20);
  const paragraphs = documentLines(resume).map(({ kind, text, parts, label }) => {
    const run = (value: string, options: { bold?: boolean; break?: number } = {}) => new TextRun({
      text: value, font: style.fontFamily, size: Math.round(fontSize(kind) * 2), color: color(kind).slice(1), ...options,
    });
    const render = (part: ContactPart) => part.url
      ? new ExternalHyperlink({ link: part.url, children: [run(part.text, { bold: isBold(kind) })] })
      : run(part.text, { bold: isBold(kind) });
    const children = parts ? parts.flatMap((part, index) => index ? [run(" | "), render(part)] : [render(part)])
      : text.split(/\r?\n/).flatMap((line, index) => [
        ...(index > 0 ? [run("", { break: 1 })] : []),
        ...(index === 0 && kind === "bullet" ? [run("• ")] : []),
        ...(index === 0 && label ? [run(label + " ", { bold: true })] : []),
        ...urlParts(line).map(render),
      ]);
    return new Paragraph({
      heading: kind === "heading" ? HeadingLevel.HEADING_1 : undefined,
      keepNext: kind === "name" || kind === "title" || kind === "heading" || kind === "detail",
      keepLines: kind === "heading" || kind === "title",
      indent: kind === "bullet" ? { left: 260, hanging: 175 } : undefined,
      border: kind === "heading" ? { bottom: { color: style.accentColor.slice(1), size: 4, space: 2, style: BorderStyle.SINGLE } } : undefined,
      spacing: { before: twips(spacingBefore[kind] * density.space), after: twips(spacingAfter[kind] * density.space), line: Math.round(240 * density.leading) },
      children,
    });
  });
  const margin = twips(a4.margin);
  return Packer.toBuffer(new Document({
    title: "Tailored Resume",
    sections: [{
      properties: { page: {
        size: { width: twips(a4.width), height: twips(a4.height) },
        margin: { top: margin, bottom: margin, left: margin, right: margin },
      } },
      children: paragraphs,
    }],
  }));
}

function renderPdf(pdf: PDFKit.PDFDocument, input: FinalResumePayload | ParsedResume) {
  const resume = exportPayload(input);
  const { style, density, fontSize, color } = layout(resume);
  const { margin } = a4;
  const width = pdf.page.width - margin * 2;
  const lines = documentLines(resume);
  const fontFor = (text: string, bold: boolean) => (standardText.test(text) ? pdfFonts[style.fontFamily] : unicodeFonts)[bold ? 1 : 0];
  for (const { kind, text, parts, label } of lines) {
    pdf.font(fontFor(text, isBold(kind))).fontSize(fontSize(kind)).fillColor(color(kind));
    const before = spacingBefore[kind] * density.space;
    const after = spacingAfter[kind] * density.space;
    const lineGap = fontSize(kind) * (density.leading - 1);
    const keepWithNext = kind === "heading" || kind === "title";
    if (pdf.y + before + pdf.currentLineHeight(true) + (keepWithNext ? density.body * density.leading + after : 0) >
        pdf.page.height - margin && pdf.y > margin) pdf.addPage();
    pdf.y += before;

    const tokens: ContactPart[] = parts ? parts.flatMap((part, index) => index ? [{ text: " | " }, part] : [part]) : urlParts(text);
    if (tokens.some(({ url }) => url)) {
      const hanging = kind === "bullet" ? pdf.widthOfString("• ") : 0;
      const startX = margin + (hanging ? 2 + hanging : 0);
      const prefix = hanging ? "• " : label ? label + " " : "";
      const runs: ContactPart[] = prefix ? [{ text: prefix }, ...tokens] : tokens;
      runs.forEach(({ text: part, url }, index) => {
        const options = { width: width - (startX - margin), continued: index < runs.length - 1, link: url ?? null, lineGap };
        if (index) pdf.text(part, options);
        else pdf.text(part, startX, pdf.y, { ...options, indent: -hanging });
      });
    } else if (kind === "bullet") {
      const hanging = pdf.widthOfString("• ");
      pdf.text("• " + text, margin + 2 + hanging, pdf.y, { width: width - 2 - hanging, indent: -hanging, lineGap });
    } else if (label) {
      pdf.font(fontFor(text, true)).text(label + " ", margin, pdf.y, { width, continued: true, lineGap });
      pdf.font(fontFor(text, false)).text(text, { width, lineGap });
    } else if (parts) {
      parts.forEach(({ text: part, url }, index) => {
        if (index) pdf.text(" | ", { continued: true, link: null });
        const options = { width, continued: index < parts.length - 1, link: url ?? null, lineGap };
        if (index) pdf.text(part, options);
        else pdf.text(part, margin, pdf.y, options);
      });
    } else {
      pdf.text(text, margin, pdf.y, { width, lineGap });
    }

    if (kind === "heading") {
      pdf.save().strokeColor(style.accentColor).lineWidth(.5)
        .moveTo(margin, pdf.y).lineTo(margin + width, pdf.y).stroke().restore();
    }
    pdf.y += after;
  }
}

export async function estimateResumePages(input: FinalResumePayload | ParsedResume) {
  const pdf = new PDFDocument({ size: "A4", margin: a4.margin, bufferPages: true });
  try {
    renderPdf(pdf, input);
    return pdf.bufferedPageRange().count;
  } finally {
    pdf.destroy();
  }
}

export function generatePdfBuffer(input: FinalResumePayload | ParsedResume): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "A4", margin: a4.margin, info: { Title: "Tailored Resume" } });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.once("end", () => resolve(Buffer.concat(chunks)));
    pdf.once("error", reject);
    try {
      renderPdf(pdf, input);
      pdf.end();
    } catch (error) {
      pdf.destroy();
      reject(error);
    }
  });
}
