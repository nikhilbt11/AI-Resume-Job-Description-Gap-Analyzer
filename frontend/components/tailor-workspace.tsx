"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { SavedReview, SavedScan, TailorCompletion } from "../../shared/account.js";
import type { FinalResumePayload } from "../../shared/resume-export.js";
import type { TailoredResumeResult, TailoredText } from "../../shared/tailor.js";
import { substantiveChange } from "../../backend/src/services/resume-hygiene";
import type { AnalysisResult } from "../lib/analysis";
import { saveReview } from "../lib/account";
import { errorMessage, submitTailoring } from "../lib/api";
import { revisedWords } from "../lib/word-diff";
import type { GuestWorkspace, ScanTab } from "../lib/workspace-session";
import { buildReview, cleanSuggestedSkills, finalResumePayload, reviewItems, type Decision, type ResumeReview } from "../lib/tailor";
import { AnalysisResults } from "./analysis-results";
import { ErrorBanner } from "./error-banner";
import { AtsProgressCard } from "./ats-progress-card";
import { ResumeExport } from "./resume-export";

function HighlightedText({ original, revised }: { original: string; revised: string }) {
  if (!substantiveChange(original, revised)) return original;
  return revisedWords(original, revised).map(({ text, added }, index) =>
    added ? <mark key={index}>{text}</mark> : <Fragment key={index}>{text}</Fragment>);
}

function DiffCard({
  item, title, decision = { mode: "accept" }, onDecision,
}: { item: TailoredText; title: string; decision?: Decision; onDecision: (value: Decision) => void }) {
  const controls = [["accept", "Accept", "✓"], ["original", "Original", "↶"], ["edit", "Edit", "✎"]] as const;
  return (
    <div className="diff-card">
      <div className="diff-columns">
        <div>
          <h5>Original</h5>
          <p>{item.original}</p>
        </div>
        <div>
          <h5>AI Tailored</h5>
          <p><HighlightedText original={item.original} revised={item.rewritten} /></p>
        </div>
      </div>
      <p className="grounding-note"><strong>Grounding Reason</strong> {item.reason}</p>
      <div className="review-controls" role="group" aria-label={"Review " + title}>
        {controls.map(([mode, label, icon]) => (
          <button type="button" key={mode} className="review-button" aria-pressed={decision.mode === mode}
            onClick={() => onDecision({ ...decision, mode })}>
            <span aria-hidden="true">{icon}</span> {label}
          </button>
        ))}
      </div>
      {decision.mode === "edit" && (
        <textarea
          className="description inline-edit"
          aria-label={"Edit " + title}
          maxLength={10_000}
          value={decision.text ?? item.rewritten}
          onChange={(event) => onDecision({ mode: "edit", text: event.target.value })}
        />
      )}
    </div>
  );
}

const reviewFilters = ["Modified Only", "All Items", "Summary", "Experience", "Projects", "Skills"] as const;

function DiffReview({
  result, review, onDecision, onSkill, onBulk,
}: {
  result: TailoredResumeResult;
  review: ResumeReview;
  onDecision: (id: string, decision: Decision) => void;
  onSkill: (keyword: string, selected: boolean) => void;
  onBulk: (useSuggestions: boolean) => void;
}) {
  const [filter, setFilter] = useState<(typeof reviewFilters)[number]>("Modified Only");
  const uplift = result.projectedScore - result.baselineScore;
  const before = new Map(result.baselineAudit?.pillars.map((pillar) => [pillar.id, pillar.score]));
  const improved = result.projectedAudit?.pillars.flatMap((pillar) => {
    const score = before.get(pillar.id);
    return score !== undefined && pillar.score > score ? [{ ...pillar, before: score }] : [];
  }) ?? [];
  const changes = review.changedCount;
  const skills = review.finalResumeState.skills.additions.length;
  const modified = (item: TailoredText) => {
    const decision = review.decisions[item.id];
    return substantiveChange(item.original, decision?.mode === "edit" ? decision.text ?? item.rewritten : item.rewritten);
  };
  const show = (section: "Summary" | "Experience" | "Projects" | "Skills") =>
    filter === "All Items" || filter === section || filter === "Modified Only";
  const visibleBullet = (item: TailoredText) => filter !== "Modified Only" || modified(item);
  const experience = result.experience.map((entry) => ({ ...entry, bullets: entry.bullets.filter(visibleBullet) }))
    .filter(({ bullets }) => bullets.length);
  const projects = result.projects.map((entry) => ({ ...entry, bullets: entry.bullets.filter(visibleBullet) }))
    .filter(({ bullets }) => bullets.length);
  const showSummary = show("Summary") && !!result.summary.source && visibleBullet(result.summary);
  const showSkills = show("Skills") && (filter !== "Modified Only" || result.skills.suggestedAdditions.length > 0);
  const reviewList = useRef<HTMLDivElement>(null);
  function card(item: TailoredText, title: string) {
    return <DiffCard key={item.id} item={item} title={title} decision={review.decisions[item.id]}
      onDecision={(decision) => onDecision(item.id, decision)} />;
  }

  return (
    <div className="review-workspace">
      <section className="review-toolbar" aria-label="Tailored review tools">
        <div className="review-toolbar-row">
          <div className="score-pill" title="Estimated ATS alignment before and after AI suggestions" aria-label="ATS score before and after tailoring">
            ATS <strong>{result.baselineScore}% <span aria-hidden="true">→</span> {result.projectedScore}%</strong>
            <span data-positive={uplift > 0}>{uplift > 0 ? "+" : ""}{uplift} pts</span>
          </div>
          <div className="review-controls">
            <button className="review-button" type="button" onClick={() => onBulk(true)}>Accept All</button>
            <button className="review-button" type="button" onClick={() => onBulk(false)}>Reset</button>
          </div>
        </div>
        <div className="review-controls filter-pills" role="group" aria-label="Filter review items">
          {reviewFilters.map((label) => <button className="review-button" type="button" key={label}
            aria-pressed={filter === label} onClick={() => { setFilter(label); reviewList.current?.scrollTo(0, 0); }}>{label}</button>)}
        </div>
        <p className="projection-note" role="status">{changes} text {changes === 1 ? "change" : "changes"} · {skills} skill {skills === 1 ? "addition" : "additions"} in draft. Score reflects AI suggestions before review.</p>
      </section>
      <div ref={reviewList} className="review-list analysis-results" tabIndex={0} role="region" aria-label="Review items">
        {result.projectedAudit && (
          <section className="audit-comparison" aria-label="Improved ATS pillars">
            <h3 className="result-heading">Improved ATS Pillars</h3>
            {improved.length ? <ul className="flex flex-wrap gap-2">
              {improved.map(({ id, label, before, score }) => (
                <li key={id} className="keyword-pill" data-kind="matched">{label} <strong>{before} → {score}</strong></li>
              ))}
            </ul> : <p className="text-xs text-[var(--muted)]">The grounded suggestions kept all pillar scores at or below baseline.</p>}
          </section>
        )}
        {!!result.newlyCoveredKeywords.length && (
          <div>
            <p className="text-xs font-semibold">Newly covered keywords</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {result.newlyCoveredKeywords.map((keyword) => <li key={keyword} className="keyword-pill" data-kind="matched">{keyword}</li>)}
            </ul>
          </div>
        )}

      {showSummary && (
        <section className="diff-section">
          <h3 className="result-heading">Summary</h3>
          {card(result.summary, "summary")}
        </section>
      )}
      {show("Experience") && !!experience.length && (
        <section className="diff-section">
          <h3 className="result-heading">Experience</h3>
          {experience.map(({ id, role, company, duration, bullets }) => (
            <div key={id} className="diff-group">
              <h4>{[role, company].filter(Boolean).join(" · ")}</h4>
              {duration && <p className="text-xs text-[var(--muted)]">{duration}</p>}
              {bullets.map((bullet, index) => card(bullet, (role || company) + ", bullet " + (index + 1)))}
            </div>
          ))}
        </section>
      )}
      {show("Projects") && !!projects.length && (
        <section className="diff-section">
          <h3 className="result-heading">Projects</h3>
          {projects.map(({ id, name, techStack, bullets }) => (
            <div key={id} className="diff-group">
              <h4>{name}</h4>
              {!!techStack.length && <p className="text-xs text-[var(--muted)]">{techStack.join(", ")}</p>}
              {bullets.map((bullet, index) => card(bullet, name + ", bullet " + (index + 1)))}
            </div>
          ))}
        </section>
      )}
      {!showSummary && !(show("Experience") && experience.length) && !(show("Projects") && projects.length) && !showSkills &&
        <p className="text-sm text-[var(--muted)]">{filter === "Modified Only" ? "No grounded changes to review. Use All Items to view the source." : "No review items in this section."}</p>}
      {showSkills && <section className="diff-section">
        <h3 className="result-heading">Skills Section Reviewer</h3>
        {result.skills.originalCategories.map(({ category, items }, index) => (
          <p key={category + index} className="text-xs">
            <strong>{category}</strong> <span className="text-[var(--muted)]">{items.join(", ")}</span>
          </p>
        ))}
        {result.skills.suggestedAdditions.length ? (
          <ul className="grid gap-2">
            {result.skills.suggestedAdditions.map((keyword) => {
              const evidence = result.skills.evidence.find((item) => item.keyword === keyword);
              return (
                <li key={keyword} className="skill-review">
                  <label>
                    <input type="checkbox" checked={review.selectedSkills.includes(keyword)}
                      onChange={(event) => onSkill(keyword, event.target.checked)} />
                    <span>{keyword}</span>
                  </label>
                  {evidence && <p>{evidence.quote}</p>}
                </li>
              );
            })}
          </ul>
        ) : <p className="text-xs text-[var(--muted)]">No additional skills could be verified.</p>}
      </section>}
      </div>
    </div>
  );
}

export function TailorWorkspace({ analysis, token, saved, guest, initialTab, onComplete, onAccountError,
  onGuestReview, onGuestDraft, onTabChange }: {
  analysis: AnalysisResult;
  token?: string;
  saved?: SavedScan;
  guest?: GuestWorkspace;
  initialTab?: ScanTab;
  onComplete: (result: TailorCompletion) => void;
  onAccountError: (error: unknown) => void;
  onGuestReview: (review: SavedReview) => void;
  onGuestDraft: (draft?: FinalResumePayload) => void;
  onTabChange: (tab: ScanTab) => void;
}) {
  const startResult = saved?.tailoredResult ?? guest?.tailoredResult;
  const startReview = saved?.review ?? guest?.review;
  const [tab, setTab] = useState<ScanTab>(startResult ? initialTab ?? guest?.tab ?? "review" : "gap");
  const [result, setResult] = useState<TailoredResumeResult | null>(() => startResult ? cleanSuggestedSkills(startResult) : null);
  const [review, setReview] = useState<ResumeReview | null>(() => result ?
    buildReview(result, analysis.chunks, startReview?.decisions, startReview?.selectedSkills, analysis.parsedResume) : null);
  const [savedId, setSavedId] = useState(saved?.id);
  const [studioDraft, setStudioDraft] = useState<FinalResumePayload | undefined>(saved?.draft ?? guest?.draft);
  const [storedDraft, setStoredDraft] = useState<FinalResumePayload | undefined>(saved?.draft);
  const reviewedResume = useMemo(() => review ? finalResumePayload(review.finalResumeState) : undefined, [review]);
  const roleFit = (result?.projectedAudit ?? result?.baselineAudit ?? analysis.baselineAudit)?.pillars
    .find(({ id }) => id === "roleFit")?.score;
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  const saveRevision = useRef(0);
  useEffect(() => () => {
    activeRequest.current?.abort();
    saveRevision.current++;
  }, []);

  function commitReview(next: ResumeReview) {
    setReview(next);
    const decisions = { decisions: next.decisions, selectedSkills: next.selectedSkills };
    if (!token) onGuestReview(decisions);
    if (!token || !savedId) return;
    const revision = ++saveRevision.current;
    setSaveStatus("saving");
    void saveReview(token, savedId, decisions)
      .then(() => {
        if (revision === saveRevision.current) setSaveStatus("saved");
      })
      .catch((failure: unknown) => {
        if (revision !== saveRevision.current) return;
        setSaveStatus("error");
        onAccountError(failure);
      });
  }

  function changeTab(next: ScanTab) {
    setTab(next);
    onTabChange(next);
  }

  function changeDraft(next?: FinalResumePayload) {
    setStudioDraft(next);
    if (!token) onGuestDraft(next);
  }

  async function generate() {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setPending(true);
    try {
      const tailored = await submitTailoring(analysis, controller.signal, token);
      if (controller.signal.aborted) return;
      setResult(tailored);
      setSavedId(tailored.savedScanId);
      onComplete(tailored);
      setReview(buildReview(tailored, analysis.chunks, {}, tailored.skills.suggestedAdditions, analysis.parsedResume));
      changeTab("review");
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorMessage(failure, "Tailoring could not be completed."));
        onAccountError(failure);
      }
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <div className="analysis-results">
      <div className="review-controls" role="group" aria-label="Resume results view">
        <button className="review-button" type="button" aria-pressed={tab === "gap"} onClick={() => changeTab("gap")}>Gap Analysis</button>
        <button className="review-button" type="button" aria-pressed={tab === "review"} disabled={!result} onClick={() => changeTab("review")}>
          Tailored Diff Review
        </button>
        <button className="review-button" type="button" aria-pressed={tab === "export"} disabled={!review} onClick={() => changeTab("export")}>
          Preview &amp; Export Resume
        </button>
      </div>
      {saveStatus === "error" && review ? (
        <p className="account-error" role="alert">Your review could not be saved.{" "}
          <button className="text-action" type="button" onClick={() => commitReview(review)}>Retry save</button>
        </p>
      ) : saveStatus !== "idle" && (
        <p className="text-xs text-[var(--muted)]" role="status">{saveStatus === "saving" ? "Saving review…" : "Review saved"}</p>
      )}
      {tab === "export" && reviewedResume ? (
        <ResumeExport resume={studioDraft ?? reviewedResume} job={analysis} roleFit={roleFit} token={token}
          savedId={savedId} savedDraft={storedDraft} onChange={changeDraft} onReset={() => changeDraft()}
          onSaved={setStoredDraft} onAccountError={onAccountError} />
      ) : tab === "review" && result && review ? (
        <DiffReview result={result} review={review}
          onDecision={(id, decision) => commitReview(buildReview(result, analysis.chunks,
            { ...review.decisions, [id]: decision }, review.selectedSkills, analysis.parsedResume))}
          onSkill={(keyword, selected) => commitReview(buildReview(result, analysis.chunks,
            review.decisions, selected ? [...review.selectedSkills, keyword] : review.selectedSkills.filter((item) => item !== keyword), analysis.parsedResume))}
          onBulk={(useSuggestions) => commitReview(buildReview(result, analysis.chunks,
            useSuggestions ? {} : Object.fromEntries(reviewItems(result).map(({ id }) => [id, { mode: "original" }])),
            useSuggestions ? result.skills.suggestedAdditions : [], analysis.parsedResume))}
        />
      ) : (
        <>
          {!result && (
            <div>
              {pending && <AtsProgressCard operation="tailoring" />}
              <button className="primary" type="button" disabled={pending} onClick={generate}>
                {pending && <span className="progress-spinner" aria-hidden="true" />}
                {pending ? "Generating ATS Resume..." : analysis.mode === "general" ? "Generate ATS Resume" : "Generate Tailored Resume (Anti-Hallucination)"}
              </button>
              {pending && <p className="mt-2 text-xs text-[var(--muted)]" role="status">Grounding suggestions in your resume…</p>}
              {error && <ErrorBanner message={error} onRetry={pending ? undefined : generate} />}
            </div>
          )}
          {!pending && <AnalysisResults result={analysis} />}
        </>
      )}
    </div>
  );
}
