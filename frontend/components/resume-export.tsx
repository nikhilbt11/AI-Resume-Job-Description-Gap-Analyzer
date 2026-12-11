"use client";

import { useEffect, useRef, useState } from "react";
import type { FinalResumePayload, ResumeExportFormat, ResumeStyleConfig } from "../../shared/resume-export.js";
import { accents, defaultSectionOrder, densities, fonts, resumeStyle, sectionLabels } from "../../backend/src/services/resume-layout";
import { saveResumeDraft } from "../lib/account";
import type { AnalysisResult } from "../lib/analysis";
import { errorMessage, estimateResume, fetchResumeExport } from "../lib/api";
import { moveItem, ResumePaperEditor } from "./resume-paper-editor";

const fontOptions = [["Inter", "Sans / Inter"], ["Calibri", "Classic / Calibri"], ["Georgia", "Serif / Georgia"]] as const;
const densityOptions = [["compact", "Compact"], ["standard", "Standard"], ["comfortable", "Comfortable"]] as const;
const accentLabels = ["Classic Black", "Executive Navy", "Deep Emerald"];

function Customizer({ config, onChange }: { config?: ResumeStyleConfig; onChange: (next: ResumeStyleConfig) => void }) {
  const style = resumeStyle(config);
  const missing = defaultSectionOrder.filter((item) => !style.sectionOrder.includes(item));
  const order = [...style.sectionOrder, ...missing];
  const hidden = new Set([...style.hiddenSections, ...missing]);
  const update = (patch: ResumeStyleConfig) => onChange({ ...style, sectionOrder: order, hiddenSections: [...hidden], ...patch });

  return (
    <>
      <fieldset className="studio-control">
        <legend>Typography &amp; layout</legend>
        <label htmlFor="studio-font">Font</label>
        <select id="studio-font" value={style.fontFamily} onChange={(event) => {
          const fontFamily = fontOptions.find(([value]) => value === event.target.value)?.[0];
          if (fontFamily) update({ fontFamily });
        }}>
          {fontOptions.map(([value, label]) => <option key={value} value={value} style={{ fontFamily: fonts[value] }}>{label}</option>)}
        </select>
        <label htmlFor="studio-density">Text size</label>
        <select id="studio-density" value={style.fontSize} onChange={(event) => {
          const fontSize = densityOptions.find(([value]) => value === event.target.value)?.[0];
          if (fontSize) update({ fontSize });
        }}>
          {densityOptions.map(([value, label]) => <option key={value} value={value}>{label} · {densities[value].body} pt</option>)}
        </select>
        <div className="studio-swatches" role="group" aria-label="Accent color">
          {accents.map((color, index) => <button type="button" key={color} aria-pressed={style.accentColor === color}
            aria-label={accentLabels[index]} title={accentLabels[index]} style={{ backgroundColor: color }}
            onClick={() => update({ accentColor: color })} />)}
        </div>
      </fieldset>
      <fieldset className="studio-control">
        <legend>Sections</legend>
        <ol className="studio-order">
          {order.map((section, index) => {
            const label = sectionLabels[section];
            return <li key={section}>
              <label>
                <input type="checkbox" checked={!hidden.has(section)} aria-label={"Show " + label} onChange={() => {
                  if (hidden.has(section)) hidden.delete(section);
                  else hidden.add(section);
                  update({ hiddenSections: [...hidden] });
                }} />
                {label}
              </label>
              <div className="paper-actions">
                <button type="button" aria-label={"Move " + label + " up"} disabled={!index}
                  onClick={() => update({ sectionOrder: moveItem(order, index, index - 1) })}>↑</button>
                <button type="button" aria-label={"Move " + label + " down"} disabled={index === order.length - 1}
                  onClick={() => update({ sectionOrder: moveItem(order, index, index + 1) })}>↓</button>
              </div>
            </li>;
          })}
        </ol>
      </fieldset>
    </>
  );
}

export function ResumeExport({ resume, job, roleFit, token, savedId, savedDraft, onChange, onReset, onSaved, onAccountError }: {
  resume: FinalResumePayload;
  job: AnalysisResult;
  roleFit?: number;
  token?: string;
  savedId?: string;
  savedDraft?: FinalResumePayload;
  onChange: (resume: FinalResumePayload) => void;
  onReset: () => void;
  onSaved: (draft: FinalResumePayload) => void;
  onAccountError: (failure: unknown) => void;
}) {
  const [pending, setPending] = useState<ResumeExportFormat | "save" | null>(null);
  const [error, setError] = useState("");
  const [estimate, setEstimate] = useState<{ pages: number; score: number | null } | null>(null);
  const [estimateError, setEstimateError] = useState(false);
  const [retryEstimate, setRetryEstimate] = useState(0);
  const [paperRevision, setPaperRevision] = useState(0);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void estimateResume(resume, job, roleFit, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) { setEstimate(data); setEstimateError(false); }
        })
        .catch(() => { if (!controller.signal.aborted) setEstimateError(true); });
    }, 550);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [resume, job, roleFit, retryEstimate]);

  async function perform(action: ResumeExportFormat | "save") {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPending(action);
    try {
      if (action === "save") {
        if (!token || !savedId) return;
        await saveResumeDraft(token, savedId, resume, controller.signal);
        if (!controller.signal.aborted) onSaved(resume);
      } else {
        const file = await fetchResumeExport(resume, action, controller.signal);
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = "Tailored_Resume." + action;
        document.body.appendChild(link);
        try { link.click(); } finally {
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorMessage(failure, action === "save" ? "The draft could not be saved." : "The download failed. Try again."));
        if (action === "save") onAccountError(failure);
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  const isSaved = !!savedDraft && JSON.stringify(savedDraft) === JSON.stringify(resume);
  return (
    <section className="resume-export" aria-label="Resume Studio">
      <div className="resume-export-actions">
        <button className="primary" type="button" disabled={pending !== null} onClick={() => perform("pdf")}>
          {pending === "pdf" && <span className="export-spinner" aria-hidden="true" />}Download ATS PDF
        </button>
        <button className="primary" type="button" disabled={pending !== null} onClick={() => perform("docx")}>
          {pending === "docx" && <span className="export-spinner" aria-hidden="true" />}Download Word (.DOCX)
        </button>
      </div>
      {pending && <p className="sr-only" role="status">{pending === "save" ? "Saving resume draft" : "Preparing download"}</p>}
      {error && <div className="export-toast">
        <p role="alert">{error}</p>
        <button type="button" className="review-button" onClick={() => setError("")}>Dismiss</button>
      </div>}
      <div className="studio-container">
        <div className="studio-grid">
          <aside className="studio-toolbar" aria-label="Resume customizer">
            <div className="studio-metrics" role="status">
              <span title="Estimated from the PDF layout">{estimate ? "≈ " + estimate.pages + (estimate.pages === 1 ? " Page" : " Pages") : "Estimating pages…"}</span>
              <span title="Content and hygiene update live. Role Fit uses the last analysis.">
                {estimate?.score != null ? "ATS estimate " + estimate.score + "%" : estimate ? "ATS estimate unavailable" : "Estimating ATS…"}
              </span>
            </div>
            {estimate?.score === null && <p className="studio-help">This scan has no recorded Role Fit score.</p>}
            {estimate?.score != null && roleFit !== undefined && <p className="studio-help">Role Fit uses the last analysis.</p>}
            {estimateError && <p className="account-error">Estimate unavailable. <button type="button" className="text-action"
              onClick={() => setRetryEstimate((value) => value + 1)}>Retry</button></p>}
            <Customizer config={resume.styleConfig} onChange={(styleConfig) => onChange({ ...resume, styleConfig })} />
            <div className="review-controls">
              <button className="review-button" type="button" disabled={pending === "save"} onClick={() => {
                onReset();
                setPaperRevision((revision) => revision + 1);
              }}>Reset Edits</button>
              {token && savedId && <button className="review-button" type="button" disabled={pending !== null || isSaved}
                onClick={() => perform("save")}>{pending === "save" ? "Saving Draft…" : isSaved ? "Draft Saved" : "Save Draft"}</button>}
            </div>
            {isSaved && <p className="studio-help" role="status">Draft saved to My Scans.</p>}
          </aside>
          <ResumePaperEditor key={paperRevision} resume={resume} onChange={onChange} />
        </div>
      </div>
    </section>
  );
}
