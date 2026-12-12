"use client";

import { useEffect, useRef, useState } from "react";
import type { FinalResumePayload, ResumeExportFormat, ResumeStyleConfig } from "../../shared/resume-export.js";
import { accents, defaultSectionOrder, densities, fonts, resumeStyle, sectionLabels } from "../../backend/src/services/resume-layout";
import { saveResumeDraft } from "../lib/account";
import type { AnalysisResult } from "../lib/analysis";
import { errorMessage, estimateResume, fetchResumeExport } from "../lib/api";
import { moveItem, ResumePaperEditor, type HighlightedResumeBullet } from "./resume-paper-editor";

const fontOptions = [["Inter", "Sans / Inter"], ["Calibri", "Classic / Calibri"], ["Georgia", "Serif / Georgia"]] as const;
const densityOptions = [["compact", "Compact"], ["standard", "Standard"], ["comfortable", "Comfortable"]] as const;
const accentLabels = ["Classic Black", "Executive Navy", "Deep Emerald"];
type WovenChange = HighlightedResumeBullet & {
  keyword: string;
  original: string;
  woven: string;
  addition: string;
  suffix: string;
  originalEnd: string;
};
const keywordCasing: Record<string, string> = {
  api: "API", apis: "APIs", aws: "AWS", ci: "CI", "ci/cd": "CI/CD", css: "CSS", github: "GitHub",
  html: "HTML", javascript: "JavaScript", "next.js": "Next.js", qa: "QA", rest: "REST",
  sql: "SQL", typescript: "TypeScript", ui: "UI", ux: "UX",
};

function skillKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function displayKeyword(value: string) {
  return value.trim().split(/\s+/u).map((word) => keywordCasing[word.toLowerCase()] ??
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}

function keywordGroups(job: AnalysisResult) {
  const mustHave = Array.from(new Map([
    ...(job.baselineAudit?.knockoutAlerts ?? []),
    ...job.missingKeywords.filter(({ priority }) => priority === "High").map(({ keyword }) => keyword),
  ].map((keyword) => [skillKey(keyword), keyword])).values());
  const niceToHave = Array.from(new Map(job.missingKeywords.filter(({ priority }) => priority === "Nice to Have")
    .map(({ keyword }) => [skillKey(keyword), keyword])).values());
  return { mustHave, niceToHave };
}

function bulletContainsKeyword(resume: FinalResumePayload, keyword: string) {
  const phrase = " " + skillKey(keyword) + " ";
  return [...resume.experience.flatMap(({ bullets }) => bullets), ...resume.projects.flatMap(({ bullets }) => bullets)]
    .some((bullet) => (" " + skillKey(bullet) + " ").includes(phrase));
}

function liveKeywordScore(resume: FinalResumePayload, job: AnalysisResult) {
  const { mustHave, niceToHave } = keywordGroups(job);
  const hasSkill = (keyword: string) => resume.skills.some((group) =>
    group.items.some((item) => skillKey(item) === skillKey(keyword)));
  const proofKeywords = [...mustHave, ...niceToHave].filter((keyword) => bulletContainsKeyword(resume, keyword));
  return Math.min(100, job.baselineScore + mustHave.filter(hasSkill).length * 2 +
    niceToHave.filter(hasSkill).length + proofKeywords.length * 2);
}

function bulletFitScore(keyword: string, bullet: string) {
  const keywordTokens = skillKey(keyword).split(" ").filter((token) => token.length > 2);
  const bulletTokens = new Set(skillKey(bullet).split(" "));
  const exact = keywordTokens.filter((token) => bulletTokens.has(token)).length * 3;
  const signals = new Set<string>();
  const value = skillKey(keyword);
  const groups: [RegExp, string[]][] = [
    [/\b(responsive|layout|layouts|mobile)\b/u, ["responsive", "layout", "layouts", "mobile", "viewport", "web", "ui", "interface", "frontend", "dashboard"]],
    [/\b(accessibility|accessible|a11y)\b/u, ["accessibility", "accessible", "a11y", "wcag", "screen", "reader", "inclusive", "ui", "interface", "frontend"]],
    [/\b(test|testing|qa|quality|automation)\b/u, ["test", "testing", "tests", "qa", "automated", "automation", "unit", "integration", "regression", "quality"]],
    [/\b(component|components|ui|ux)\b/u, ["component", "components", "ui", "ux", "react", "interface", "frontend", "design", "system"]],
    [/\b(api|apis|rest|graphql|backend)\b/u, ["api", "apis", "rest", "graphql", "backend", "service", "integration", "endpoint"]],
  ];
  for (const [pattern, terms] of groups) {
    if (pattern.test(value)) for (const term of terms) signals.add(term);
  }
  const related = Array.from(signals).filter((term) => bulletTokens.has(term)).length;
  return exact + related;
}

function findRelevantBullet(resume: FinalResumePayload, keyword: string): HighlightedResumeBullet | null {
  function bestIn(section: "experience" | "projects") {
    const entries = section === "experience" ? resume.experience : resume.projects;
    let best: HighlightedResumeBullet | null = null;
    let bestScore = 0;
    entries.forEach((entry, entryIndex) => entry.bullets.forEach((bullet, bulletIndex) => {
      const score = bulletFitScore(keyword, bullet);
      if (score > bestScore) {
        bestScore = score;
        best = { section, entryIndex, bulletIndex };
      }
    }));
    return best;
  }
  return bestIn("experience") ?? bestIn("projects");
}

function bulletAt(resume: FinalResumePayload, location: HighlightedResumeBullet) {
  return location.section === "experience"
    ? resume.experience[location.entryIndex]?.bullets[location.bulletIndex]
    : resume.projects[location.entryIndex]?.bullets[location.bulletIndex];
}

function replaceBullet(resume: FinalResumePayload, location: HighlightedResumeBullet, value: string) {
  if (value.length > 10_000) return null;
  const styleConfig = resume.styleConfig && {
    ...resume.styleConfig,
    hiddenSections: (resume.styleConfig.hiddenSections ?? []).filter((section) => section !== location.section),
  };
  if (location.section === "experience") {
    const entry = resume.experience[location.entryIndex];
    if (!entry || entry.bullets[location.bulletIndex] === undefined) return null;
    const bullets = [...entry.bullets];
    bullets[location.bulletIndex] = value;
    const experience = [...resume.experience];
    experience[location.entryIndex] = { ...entry, bullets };
    return { ...resume, experience, ...(styleConfig ? { styleConfig } : {}) };
  }
  const project = resume.projects[location.entryIndex];
  if (!project || project.bullets[location.bulletIndex] === undefined) return null;
  const bullets = [...project.bullets];
  bullets[location.bulletIndex] = value;
  const projects = [...resume.projects];
  projects[location.entryIndex] = { ...project, bullets };
  return { ...resume, projects, ...(styleConfig ? { styleConfig } : {}) };
}

function createWovenChange(location: HighlightedResumeBullet, original: string, keyword: string): WovenChange {
  const trailingWhitespace = original.match(/\s*$/u)?.[0] ?? "";
  const trimmed = original.slice(0, original.length - trailingWhitespace.length);
  const punctuation = /[.!?]$/u.test(trimmed) ? trimmed.slice(-1) : "";
  const stem = punctuation ? trimmed.slice(0, -1) : trimmed;
  const addition = ", including " + displayKeyword(keyword);
  const suffix = addition + (punctuation || ".") + trailingWhitespace;
  return {
    ...location, keyword, original,
    woven: stem + suffix,
    addition,
    suffix,
    originalEnd: punctuation + trailingWhitespace,
  };
}

function findWovenBullet(resume: FinalResumePayload, change: WovenChange) {
  const entries = change.section === "experience" ? resume.experience : resume.projects;
  const candidates = entries.flatMap((entry, entryIndex) => entry.bullets.flatMap((bullet, bulletIndex) =>
    bullet === change.woven || bullet.endsWith(change.suffix) ||
      bullet.toLowerCase().includes(change.addition.toLowerCase())
      ? [{ section: change.section, entryIndex, bulletIndex, bullet }]
      : []));
  return candidates.find(({ entryIndex, bulletIndex, bullet }) =>
    entryIndex === change.entryIndex && bulletIndex === change.bulletIndex && bullet === change.woven) ?? candidates[0];
}

function restoreWovenBullet(resume: FinalResumePayload, change: WovenChange) {
  const found = findWovenBullet(resume, change);
  if (!found) return null;
  let value: string;
  if (found.bullet === change.woven) value = change.original;
  else if (found.bullet.endsWith(change.suffix)) {
    value = found.bullet.slice(0, -change.suffix.length) + change.originalEnd;
  } else {
    const position = found.bullet.toLowerCase().lastIndexOf(change.addition.toLowerCase());
    if (position === -1) return null;
    value = found.bullet.slice(0, position) + found.bullet.slice(position + change.addition.length);
  }
  return { resume: replaceBullet(resume, found, value), location: found };
}

function categoryPattern(keyword: string) {
  const value = skillKey(keyword);
  if (/\b(test|testing|qa|quality)\b/u.test(value)) return /\b(test|testing|qa|quality)\b/iu;
  if (/\b(api|apis|backend|server|rest|graphql|database)\b/u.test(value)) return /\b(backend|api|apis)\b/iu;
  if (/\b(cloud|delivery|devops|deployment|ci cd)\b/u.test(value)) return /\b(cloud|delivery|devops)\b/iu;
  if (/\b(frontend|ui|ux|component|accessibility|responsive|react|css|html|tailwind)\b/u.test(value)) {
    return /\b(frontend|ui|ux|web|accessibility)\b/iu;
  }
  if (/\b(tool|git|github)\b/u.test(value)) return /\b(tool|practice|core skill)\b/iu;
  return null;
}

function toggleResumeSkill(resume: FinalResumePayload, keyword: string, added: boolean) {
  const key = skillKey(keyword);
  if (added) {
    return {
      ...resume,
      skills: resume.skills.map((group) => ({ ...group, items: group.items.filter((item) => skillKey(item) !== key) })),
    };
  }

  if (resume.skills.some((group) => group.items.some((item) => skillKey(item) === key))) return resume;
  const pattern = categoryPattern(keyword);
  let groupIndex = pattern ? resume.skills.findIndex(({ category }) => pattern.test(category)) : -1;
  let createCategory = false;
  if (groupIndex === -1) {
    groupIndex = resume.skills.findIndex(({ category }) => /\b(tools?|practices?|core skills?)\b/iu.test(category));
    if (groupIndex === -1) {
      groupIndex = resume.skills.findIndex(({ category, items }) => !category.trim() && !items.length);
      createCategory = groupIndex === -1;
    }
  }

  if (createCategory && resume.skills.length >= 120) return null;
  if (groupIndex !== -1 && resume.skills[groupIndex].items.length >= 200) return null;
  const skills = [...resume.skills];
  if (createCategory) skills.push({ category: "Tools & Practices", items: [displayKeyword(keyword)] });
  else {
    const group = skills[groupIndex];
    skills[groupIndex] = {
      ...group,
      category: group.category.trim() ? group.category : "Tools & Practices",
      items: [...group.items, displayKeyword(keyword)],
    };
  }
  const styleConfig = resume.styleConfig && {
    ...resume.styleConfig,
    hiddenSections: (resume.styleConfig.hiddenSections ?? []).filter((section) => section !== "skills"),
  };
  return { ...resume, skills, ...(styleConfig ? { styleConfig } : {}) };
}

function MissingKeywordInjector({ resume, job, onChange, onHighlight }: {
  resume: FinalResumePayload;
  job: AnalysisResult;
  onChange: (resume: FinalResumePayload) => void;
  onHighlight: (location: HighlightedResumeBullet | null) => void;
}) {
  const [error, setError] = useState("");
  const [weavePrompts, setWeavePrompts] = useState<Map<string, string>>(() => new Map());
  const [wovenChanges, setWovenChanges] = useState<Map<string, WovenChange>>(() => new Map());
  const { mustHave, niceToHave } = keywordGroups(job);
  const allKeywords = [...mustHave.map((keyword) => ({ keyword, priority: "must" as const })),
    ...niceToHave.map((keyword) => ({ keyword, priority: "nice" as const }))];
  const isAdded = (keyword: string) => resume.skills.some((group) =>
    group.items.some((item) => skillKey(item) === skillKey(keyword)));
  const coveredCount = allKeywords.filter(({ keyword }) => isAdded(keyword)).length;
  const visiblePrompts = Array.from(weavePrompts.entries()).filter(([key, keyword]) =>
    isAdded(keyword) && (wovenChanges.has(key) || (!bulletContainsKeyword(resume, keyword) && !!findRelevantBullet(resume, keyword))));

  function dismissPrompt(key: string) {
    setWeavePrompts((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }

  function weaveKeyword(key: string, keyword: string) {
    const location = findRelevantBullet(resume, keyword);
    const original = location && bulletAt(resume, location);
    if (!location || !original?.trim()) {
      setError("No relevant Experience or Project bullet is available for this keyword.");
      return;
    }
    const change = createWovenChange(location, original, keyword);
    if (change.woven.length > 10_000) {
      setError("The selected bullet is too long to add this keyword.");
      return;
    }
    const next = replaceBullet(resume, location, change.woven);
    if (!next) {
      setError("The selected resume bullet is no longer available.");
      return;
    }
    setError("");
    setWovenChanges((current) => new Map(current).set(key, change));
    onChange(next);
    onHighlight(location);
  }

  function undoWeave(key: string) {
    const change = wovenChanges.get(key);
    if (!change) return;
    const restored = restoreWovenBullet(resume, change);
    if (!restored?.resume) {
      setError("The edited bullet could not be restored because it changed after weaving.");
      return;
    }
    setError("");
    setWovenChanges((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
    onChange(restored.resume);
    onHighlight(restored.location);
  }

  function renderGroup(title: string, keywords: string[], priority: "must" | "nice") {
    if (!keywords.length) return null;
    return <div className="keyword-injector-group">
      <h4>{title}</h4>
      <ul>
        {keywords.map((keyword) => {
          const added = isAdded(keyword);
          const label = displayKeyword(keyword);
          return <li key={skillKey(keyword)}>
            <button type="button" className="keyword-injector-chip" data-priority={priority} data-added={added}
              aria-pressed={added} aria-label={(added ? "Remove " : "Add ") + label + (added ? " from resume skills" : " to resume skills")}
              onClick={() => {
                let next = toggleResumeSkill(resume, keyword, added);
                let toggleError = "";
                if (!next) {
                  setError("The Skills section is full. Remove an item or category before adding another keyword.");
                  return;
                }
                const key = skillKey(keyword);
                if (added) {
                  const change = wovenChanges.get(key);
                  if (change) {
                    const restored = restoreWovenBullet(next, change);
                    if (restored?.resume) {
                      next = restored.resume;
                      onHighlight(restored.location);
                      setWovenChanges((current) => {
                        const updated = new Map(current);
                        updated.delete(key);
                        return updated;
                      });
                    } else {
                      toggleError = "The edited bullet could not be restored because it changed after weaving.";
                    }
                  }
                  dismissPrompt(key);
                } else {
                  const location = !bulletContainsKeyword(resume, keyword) && findRelevantBullet(resume, keyword);
                  if (location) {
                    setWeavePrompts((current) => new Map(current).set(key, keyword));
                  } else {
                    dismissPrompt(key);
                  }
                }
                setError(toggleError);
                onChange(next);
              }}>
              <span aria-hidden="true">{added ? "✓ Added:" : "+"}</span> {label}
            </button>
          </li>;
        })}
      </ul>
    </div>;
  }

  return <section className="keyword-injector" aria-labelledby="keyword-injector-title">
    <div className="keyword-injector-heading">
      <div>
        <h3 id="keyword-injector-title">Missing JD Keywords (Click to add if you have this skill)</h3>
        <p>Only add skills you genuinely possess.</p>
      </div>
    </div>
    {allKeywords.length === 0 || coveredCount === allKeywords.length ? (
      <p className="keywords-covered" role="status">All JD keywords covered ✓</p>
    ) : <div className="keyword-injector-groups">
      {renderGroup("Must-Have (Knockout Risks)", mustHave, "must")}
      {renderGroup("Nice-to-Have", niceToHave, "nice")}
    </div>}
    {visiblePrompts.map(([key, keyword]) => {
      const label = displayKeyword(keyword);
      const woven = wovenChanges.has(key);
      return <div className="keyword-weave-prompt" key={key} aria-label={"Weave suggestion for " + label}>
        <p>{woven ? `✓ ${label} woven into bullet` : `Boost Experience Proof: Weave ${label} into your best-matching bullet?`}</p>
        <div className="keyword-weave-actions">
          <button type="button" className={woven ? "keyword-weave-done" : "keyword-weave-button"}
            aria-label={woven ? "Undo weaving " + label + " into bullet" : undefined}
            onClick={() => woven ? undoWeave(key) : weaveKeyword(key, keyword)}>
            {woven ? "✓ Woven into bullet • Undo" : "+ Weave into Bullet"}
          </button>
          <button type="button" className="keyword-weave-dismiss" aria-label={"Dismiss weave suggestion for " + label}
            onClick={() => dismissPrompt(key)}>×</button>
        </div>
      </div>;
    })}
    {error && <p className="keyword-injector-error" role="alert">{error}</p>}
  </section>;
}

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
  const [highlightedBullet, setHighlightedBullet] = useState<HighlightedResumeBullet | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!highlightedBullet) return;
    const target = document.querySelector(".paper-bullets li[data-weave-highlighted='true']");
    target?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "center",
    });
    const timer = window.setTimeout(() => setHighlightedBullet(null), 3000);
    return () => window.clearTimeout(timer);
  }, [highlightedBullet]);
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
  const liveScore = liveKeywordScore(resume, job);
  return (
    <section className="resume-export" aria-label="Resume Studio">
      <header className="resume-studio-heading">
        <h3>Live Resume Studio</h3>
        <p className="live-ats-score" role="status" aria-live="polite"
          title="Immediate preview: +2 for each Must-Have, +1 for each Nice-to-Have, and +2 for Experience Proof, capped at 100.">
          <strong>Live ATS Score:</strong> {job.baselineScore}{liveScore !== job.baselineScore && <> <span aria-hidden="true">→</span> {liveScore}</>} / 100
        </p>
      </header>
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
      <MissingKeywordInjector resume={resume} job={job} onChange={onChange} onHighlight={setHighlightedBullet} />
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
          <ResumePaperEditor key={paperRevision} resume={resume} onChange={onChange} highlightedBullet={highlightedBullet ?? undefined} />
        </div>
      </div>
    </section>
  );
}
