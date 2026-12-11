"use client";

import { useEffect, useRef, useState } from "react";
import type { FinalResumePayload, ResumeExportFormat } from "../../shared/resume-export.js";
import { fetchResumeExport } from "../lib/api";

function BulletList({ bullets }: { bullets: string[] }) {
  const items = bullets.map((item) => item.trim().replace(/^(?:(?:[•●▪◦‣]\s*|[-*]\s+|\d{1,3}[.)]\s+))+/u, ""))
    .filter((item) => item.trim() && !/^\d+\s*(?:days?|months?)$/i.test(item));
  return items.length ? <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul> : null;
}

function ResumePaper({ resume }: { resume: FinalResumePayload }) {
  const { contactInfo, summary, experience, projects, skills } = resume;
  const contacts: { text: string; url?: string }[] = [contactInfo.phone, contactInfo.email, contactInfo.location]
    .flatMap((value) => value.trim() ? [{ text: value.trim() }] : []);
  for (const link of contactInfo.links) {
    const text = link.trim();
    if (!text) continue;
    let url: URL | undefined;
    try { url = new URL(text.startsWith("www.") ? "https://" + text : text); } catch { /* Plain contact label. */ }
    const host = url?.hostname.replace(/^www\./i, "");
    const label = host === "linkedin.com" || /\bl\s*i\s*n\s*k\s*e\s*d\s*i\s*n\b/iu.test(text) ? "LinkedIn"
      : host === "github.com" || /\bg\s*i\s*t\s*h\s*u\s*b\b/iu.test(text) ? "GitHub" : text;
    contacts.push({ text: label, url: url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : undefined });
  }
  const bottom = [
    ["CERTIFICATIONS", resume.certifications],
    ["EDUCATION", resume.education],
    ["EXTRA-CURRICULAR ACTIVITIES", resume.activities],
    ["ACHIEVEMENTS", resume.achievements],
    ["ADDITIONAL INFORMATION", resume.additionalInformation],
  ] as const;
  const jobs = experience.filter(({ role, company, duration, bullets }) => [role, company, duration, ...bullets].some((value) => value.trim()));
  const projectEntries = projects.filter(({ name, techStack, bullets }) => [name, ...techStack, ...bullets].some((value) => value.trim()));
  const skillGroups = skills.filter(({ items }) => items.some((item) => item.trim()));
  return (
    <article className="resume-paper" aria-label="Live ATS paper preview">
      {contactInfo.name.trim() && <h3 className="resume-name">{contactInfo.name}</h3>}
      {!!contacts.length && <p className="resume-contact">{contacts.map(({ text, url }, index) => (
        <span key={index}>{index > 0 && " | "}{url ? <a href={url}>{text}</a> : text}</span>
      ))}</p>}
      {summary.trim() && <section><h4>SUMMARY</h4><p>{summary}</p></section>}
      {!!skillGroups.length && (
        <section>
          <h4>SKILLS</h4>
          {skillGroups.map(({ category, items }, index) => (
            <p key={index}>{category.trim() && category + ": "}{items.filter((item) => item.trim()).join(", ")}</p>
          ))}
        </section>
      )}
      {!!jobs.length && (
        <section>
          <h4>EXPERIENCE</h4>
          {jobs.map(({ role, company, duration, bullets }, index) => (
            <div className="paper-entry" key={index}>
              {[role, company].some((value) => value.trim()) && <h5>{[role, company].filter((value) => value.trim()).join(" | ")}</h5>}
              {duration.trim() && <p className="resume-detail">{duration}</p>}
              <BulletList bullets={bullets} />
            </div>
          ))}
        </section>
      )}
      {!!projectEntries.length && (
        <section>
          <h4>PROJECTS</h4>
          {projectEntries.map(({ name, techStack, bullets }, index) => (
            <div className="paper-entry" key={index}>
              {name.trim() && <h5>{name}</h5>}
              {techStack.some((item) => item.trim()) && <p className="resume-detail"><strong>Tech Stack:</strong> {techStack.filter((item) => item.trim()).join(", ")}</p>}
              <BulletList bullets={bullets} />
            </div>
          ))}
        </section>
      )}
      {bottom.map(([heading, entries]) => entries?.some((entry) => entry.trim()) && (
        <section key={heading}>
          <h4>{heading}</h4>{entries.filter((entry) => entry.trim()).map((entry, index) => <p key={index}>{heading === "ADDITIONAL INFORMATION" ? entry.replace(/,+\s*$/, "") : entry}</p>)}
        </section>
      ))}
    </article>
  );
}

export function ResumeExport({ resume }: { resume: FinalResumePayload }) {
  const [pending, setPending] = useState<ResumeExportFormat | null>(null);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function download(format: ResumeExportFormat) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPending(format);
    try {
      const file = await fetchResumeExport(resume, format, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "Tailored_Resume." + format;
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "The download failed. Try again.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  const actions = [["pdf", "Download ATS PDF"], ["docx", "Download Word (.DOCX)"]] as const;
  return (
    <section className="resume-export" aria-label="Preview and export resume">
      <div className="resume-export-actions">
        {actions.map(([format, title]) => (
          <button className="primary" type="button" key={format} disabled={pending !== null} onClick={() => download(format)}>
            {pending === format && <span className="export-spinner" aria-hidden="true" />}
            {title}
          </button>
        ))}
      </div>
      {pending && <p className="sr-only" role="status">Preparing {pending.toUpperCase()} download</p>}
      {error && (
        <div className="export-toast">
          <p role="alert">{error}</p>
          <button type="button" className="review-button" onClick={() => setError("")}>Dismiss</button>
        </div>
      )}
      <ResumePaper resume={resume} />
    </section>
  );
}
