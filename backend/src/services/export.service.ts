import { createRequire } from "node:module";
import { BorderStyle, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import PDFDocument from "pdfkit";
import type { FinalResumePayload } from "../../../shared/resume-export.js";
import { durationBadge, githubLabel, linkedinLabel, resumeBulletMarker } from "./parser.service.js";

type LineKind = "name" | "contact" | "heading" | "title" | "detail" | "text" | "bullet";
type ContactPart = { text: string; url?: string };
type ResumeLine = { kind: LineKind; text: string; parts?: ContactPart[]; label?: string };

const margin = 0.6 * 72;
const bodySize = 11;
const fontSize: Record<LineKind, number> = {
  name: 16, contact: 10.5, heading: 11, title: 11, detail: 10.5, text: bodySize, bullet: bodySize,
};
const spacingBefore: Record<LineKind, number> = {
  name: 0, contact: 0, heading: 10, title: 4, detail: 0, text: 0, bullet: 0,
};
const spacingAfter: Record<LineKind, number> = {
  name: 4, contact: 2, heading: 4, title: 1, detail: 2, text: 4, bullet: 2,
};
const bold = new Set<LineKind>(["name", "heading", "title"]);
const secondary = new Set<LineKind>(["contact", "detail"]);
const require = createRequire(import.meta.url);
const pdfRegular = require.resolve("@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf");
const pdfBold = require.resolve("@expo-google-fonts/noto-sans/700Bold/NotoSans_700Bold.ttf");

const ink = "17202C";
const muted = "495464";
const divider = "CBD2DC";

function contactParts(contact: FinalResumePayload["contactInfo"]): ContactPart[] {
  const basic = [contact.phone, contact.email, contact.location].flatMap((text) => text.trim() ? [{ text: text.trim() }] : []);
  return [...basic, ...contact.links.flatMap((link) => {
    const text = link.trim();
    if (!text) return [];
    const parsed = URL.parse(text.startsWith("www.") ? "https://" + text : text);
    const host = parsed?.hostname.replace(/^www\./i, "");
    const url = parsed && ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : undefined;
    const label = host === "linkedin.com" || linkedinLabel.test(text) ? "LinkedIn"
      : host === "github.com" || githubLabel.test(text) ? "GitHub" : text;
    return [{ text: label, url }];
  })];
}

function documentLines(resume: FinalResumePayload): ResumeLine[] {
  const lines: ResumeLine[] = [];
  function add(kind: LineKind, text: string) {
    let content = text.trim();
    if (kind === "bullet") {
      while (resumeBulletMarker.test(content)) content = content.replace(resumeBulletMarker, "").trimStart();
      if (durationBadge.test(content)) return;
    }
    if (content) lines.push({ kind, text: content });
  }

  const { contactInfo, summary, experience, projects, skills } = resume;
  add("name", contactInfo.name);
  const parts = contactParts(contactInfo);
  if (parts.length) lines.push({ kind: "contact", text: parts.map(({ text }) => text).join(" | "), parts });
  if (summary.trim()) {
    add("heading", "SUMMARY");
    add("text", summary);
  }

  const skillGroups = skills.filter(({ items }) => items.some((value) => value.trim()));
  if (skillGroups.length) {
    add("heading", "SKILLS");
    for (const { category, items } of skillGroups) {
      const list = items.filter((value) => value.trim()).join(", ");
      add("text", category.trim() ? category + ": " + list : list);
    }
  }

  const jobs = experience.filter(({ role, company, duration, bullets }) => [role, company, duration, ...bullets].some((value) => value.trim()));
  if (jobs.length) {
    add("heading", "EXPERIENCE");
    for (const { role, company, duration, bullets } of jobs) {
      add("title", [role, company].filter((value) => value.trim()).join(" | "));
      add("detail", duration);
      bullets.forEach((bullet) => add("bullet", bullet));
    }
  }

  const projectEntries = projects.filter(({ name, techStack, bullets }) => [name, ...techStack, ...bullets].some((value) => value.trim()));
  if (projectEntries.length) {
    add("heading", "PROJECTS");
    for (const { name, techStack, bullets } of projectEntries) {
      add("title", name);
      const stack = techStack.filter((value) => value.trim()).join(", ");
      if (stack) lines.push({ kind: "detail", label: "Tech Stack:", text: stack });
      bullets.forEach((bullet) => add("bullet", bullet));
    }
  }

  const bottom = [
    ["CERTIFICATIONS", resume.certifications],
    ["EDUCATION", resume.education],
    ["EXTRA-CURRICULAR ACTIVITIES", resume.activities],
    ["ACHIEVEMENTS", resume.achievements],
    ["ADDITIONAL INFORMATION", resume.additionalInformation],
  ] as const;
  for (const [heading, entries] of bottom) {
    if (!entries?.some((value) => value.trim())) continue;
    add("heading", heading);
    entries.forEach((entry) => add("text", heading === "ADDITIONAL INFORMATION" ? entry.replace(/,+\s*$/, "") : entry));
  }
  return lines;
}

export function generateDocxBuffer(resume: FinalResumePayload): Promise<Buffer> {
  const paragraphs = documentLines(resume).map(({ kind, text, parts, label }) => new Paragraph({
    heading: kind === "heading" ? HeadingLevel.HEADING_1 : undefined,
    keepNext: kind === "name" || kind === "title" || kind === "heading" || kind === "detail",
    keepLines: kind === "heading" || kind === "title",
    indent: kind === "bullet" ? { left: 260, hanging: 175 } : undefined,
    border: kind === "heading" ? { bottom: { color: divider, size: 4, space: 2, style: BorderStyle.SINGLE } } : undefined,
    spacing: { before: spacingBefore[kind] * 20, after: spacingAfter[kind] * 20, line: 264 },
    children: parts ? parts.flatMap((part, index) => {
      const run = new TextRun({ text: part.text, font: "Arial", size: 21, color: muted });
      const value = part.url ? new ExternalHyperlink({ link: part.url, children: [run] }) : run;
      return index ? [new TextRun({ text: " | ", font: "Arial", size: 21, color: muted }), value] : [value];
    }) : label ? [
      new TextRun({ text: label + " ", bold: true, font: "Arial", size: fontSize[kind] * 2, color: muted }),
      new TextRun({ text, font: "Arial", size: fontSize[kind] * 2, color: muted }),
    ] : text.split(/\r?\n/).map((line, index) => new TextRun({
      text: index === 0 && kind === "bullet" ? "• " + line : line, break: index > 0 ? 1 : undefined,
      font: "Arial", size: fontSize[kind] * 2, color: secondary.has(kind) ? muted : ink, bold: bold.has(kind),
    })),
  }));
  return Packer.toBuffer(new Document({
    title: "Tailored Resume",
    sections: [{
      properties: {
        page: {
          size: { width: 12240, height: 15840 },
          margin: { top: 864, bottom: 864, left: 864, right: 864 },
        },
      },
      children: paragraphs,
    }],
  }));
}

export function generatePdfBuffer(resume: FinalResumePayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: "LETTER", margin, info: { Title: "Tailored Resume" } });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk: Buffer) => chunks.push(chunk));
    pdf.once("end", () => resolve(Buffer.concat(chunks)));
    pdf.once("error", reject);
    try {
      pdf.registerFont("Resume", pdfRegular).registerFont("Resume Bold", pdfBold);
      const width = pdf.page.width - margin * 2;
      for (const { kind, text, parts, label } of documentLines(resume)) {
        pdf.font(bold.has(kind) ? "Resume Bold" : "Resume")
          .fontSize(fontSize[kind]).fillColor("#" + (secondary.has(kind) ? muted : ink));
        const requiredHeight = spacingBefore[kind] + pdf.currentLineHeight(true) +
          (kind === "heading" || kind === "title" ? bodySize * 1.6 + spacingAfter[kind] : 0);
        if (pdf.y + requiredHeight > pdf.page.height - margin) pdf.addPage();
        else pdf.y += spacingBefore[kind];

        if (kind === "bullet") {
          const hanging = pdf.widthOfString("• ");
          pdf.text("• " + text, margin + 2 + hanging, pdf.y,
            { width: width - 2 - hanging, indent: -hanging, lineGap: 1.5 });
        } else if (label) {
          pdf.font("Resume Bold").text(label + " ", margin, pdf.y, { width, continued: true });
          pdf.font("Resume").text(text, { width });
        } else if (parts) {
          parts.forEach(({ text, url }, index) => {
            if (index) pdf.text(" | ", { continued: true, link: null });
            const options = { width, continued: index < parts.length - 1, link: url ?? null };
            if (index) pdf.text(text, options);
            else pdf.text(text, margin, pdf.y, options);
          });
        } else {
          pdf.text(text, margin, pdf.y, { width, lineGap: 1.5 });
        }

        if (kind === "heading") {
          pdf.save().strokeColor("#" + divider).lineWidth(0.5)
            .moveTo(margin, pdf.y).lineTo(margin + width, pdf.y).stroke().restore();
        }
        pdf.y += spacingAfter[kind];
      }
      pdf.end();
    } catch (error) {
      pdf.destroy();
      reject(error);
    }
  });
}
