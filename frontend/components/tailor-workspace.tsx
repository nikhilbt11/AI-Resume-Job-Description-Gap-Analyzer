"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import type { SavedScan, TailorCompletion } from "../../shared/account.js";
import type { TailoredResumeResult, TailoredText } from "../../shared/tailor.js";
import type { AnalysisResult } from "../lib/analysis";
import { saveReview } from "../lib/account";
import { errorMessage, submitTailoring } from "../lib/api";
import { buildReview, cleanSuggestedSkills, finalResumePayload, reviewItems, type Decision, type ResumeReview } from "../lib/tailor";
import { AnalysisResults } from "./analysis-results";
import { ErrorBanner } from "./error-banner";
import { ResumeExport } from "./resume-export";

function HighlightedText({ text, keywords }: { text: string; keywords: string[] }) {
  if (!keywords.length) return text;
  const alternatives = [...keywords].sort((a, b) => b.length - a.length)
    .map((keyword) => keyword.replace(/[.*+?^\${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  const pattern = new RegExp("(?<![\\p{L}\\p{N}_+#])(" + alternatives.join("|") + ")(?![\\p{L}\\p{N}_+#])", "giu");
  return text.split(pattern).map((part, index) =>
    index % 2 ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>);
}

function DiffCard({
  item, title, decision = { mode: "accept" }, onDecision,
}: { item: TailoredText; title: string; decision?: Decision; onDecision: (value: Decision) => void }) {
  const controls = [["accept", "Accept"], ["original", "Keep Original"], ["edit", "Inline Edit"]] as const;
  return (
    <div className="diff-card">
      <div className="diff-columns">
        <div>
          <h5>Original</h5>
          <p>{item.original}</p>
        </div>
        <div>
          <h5>AI Tailored</h5>
          <p><HighlightedText text={item.rewritten} keywords={item.keywordsAdded} /></p>
        </div>
      </div>
      <p className="grounding-note"><strong>Grounding Reason</strong> {item.reason}</p>
      <div className="review-controls" role="group" aria-label={"Review " + title}>
        {controls.map(([mode, label]) => (
          <button type="button" key={mode} className="review-button" aria-pressed={decision.mode === mode}
            onClick={() => onDecision({ ...decision, mode })}>
            {label}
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

function DiffReview({
  result, review, onDecision, onSkill, onBulk,
}: {
  result: TailoredResumeResult;
  review: ResumeReview;
  onDecision: (id: string, decision: Decision) => void;
  onSkill: (keyword: string, selected: boolean) => void;
  onBulk: (useSuggestions: boolean) => void;
}) {
  const uplift = result.projectedScore - result.baselineScore;
  const changes = review.changedCount;
  const skills = review.finalResumeState.skills.additions.length;
  function card(item: TailoredText, title: string) {
    return <DiffCard key={item.id} item={item} title={title} decision={review.decisions[item.id]}
      onDecision={(decision) => onDecision(item.id, decision)} />;
  }

  return (
    <div className="analysis-results">
      <section className="uplift-banner" aria-label="ATS score projection">
        <div className="uplift-values">
          <div><p>Baseline ATS Score</p><strong>{result.baselineScore}%</strong></div>
          <span aria-hidden="true">→</span>
          <div><p>Projected ATS Score</p><strong>{result.projectedScore}%</strong></div>
        </div>
        <p className="projection-note">
          {uplift > 0 ? "+" : ""}{uplift} percentage points · Estimate for the AI suggestions before review edits.
        </p>
        {!!result.newlyCoveredKeywords.length && (
          <div className="mt-3">
            <p className="text-xs font-semibold">Newly covered keywords</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {result.newlyCoveredKeywords.map((keyword) => <li key={keyword} className="keyword-pill" data-kind="matched">{keyword}</li>)}
            </ul>
          </div>
        )}
      </section>

      <div>
        <div className="review-controls">
          <button className="review-button" type="button" onClick={() => onBulk(true)}>Accept All Changes</button>
          <button className="review-button" type="button" onClick={() => onBulk(false)}>Reset to Original</button>
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]" role="status">
          {changes} {changes === 1 ? "text change" : "text changes"} and {skills} {skills === 1 ? "skill addition" : "skill additions"} in your reviewed draft
        </p>
      </div>

      {result.summary.source && (
        <section className="diff-section">
          <h3 className="result-heading">Summary</h3>
          {card(result.summary, "summary")}
        </section>
      )}
      {!!result.experience.length && (
        <section className="diff-section">
          <h3 className="result-heading">Experience</h3>
          {result.experience.map(({ id, role, company, duration, bullets }) => (
            <div key={id} className="diff-group">
              <h4>{[role, company].filter(Boolean).join(" · ")}</h4>
              {duration && <p className="text-xs text-[var(--muted)]">{duration}</p>}
              {bullets.map((bullet, index) => card(bullet, (role || company) + ", bullet " + (index + 1)))}
            </div>
          ))}
        </section>
      )}
      {!!result.projects.length && (
        <section className="diff-section">
          <h3 className="result-heading">Projects</h3>
          {result.projects.map(({ id, name, techStack, bullets }) => (
            <div key={id} className="diff-group">
              <h4>{name}</h4>
              {!!techStack.length && <p className="text-xs text-[var(--muted)]">{techStack.join(", ")}</p>}
              {bullets.map((bullet, index) => card(bullet, name + ", bullet " + (index + 1)))}
            </div>
          ))}
        </section>
      )}
      {!reviewItems(result).length && <p className="text-sm text-[var(--muted)]">The original text has been preserved. No editable passages could be verified.</p>}

      <section className="diff-section">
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
      </section>
    </div>
  );
}

export function TailorWorkspace({ analysis, token, saved, onComplete, onAccountError }: {
  analysis: AnalysisResult;
  token?: string;
  saved?: SavedScan;
  onComplete: (result: TailorCompletion) => void;
  onAccountError: (error: unknown) => void;
}) {
  const [tab, setTab] = useState<"gap" | "review" | "export">(saved ? "review" : "gap");
  const [result, setResult] = useState<TailoredResumeResult | null>(() =>
    saved ? cleanSuggestedSkills(saved.tailoredResult) : null);
  const [review, setReview] = useState<ResumeReview | null>(() => result ?
    buildReview(result, analysis.chunks, saved?.review?.decisions, saved?.review?.selectedSkills) : null);
  const [savedId, setSavedId] = useState(saved?.id);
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
    if (!token || !savedId) return;
    const revision = ++saveRevision.current;
    setSaveStatus("saving");
    void saveReview(token, savedId, { decisions: next.decisions, selectedSkills: next.selectedSkills })
      .then(() => {
        if (revision === saveRevision.current) setSaveStatus("saved");
      })
      .catch((failure: unknown) => {
        if (revision !== saveRevision.current) return;
        setSaveStatus("error");
        onAccountError(failure);
      });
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
      setReview(buildReview(tailored, analysis.chunks));
      setTab("review");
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
        <button className="review-button" type="button" aria-pressed={tab === "gap"} onClick={() => setTab("gap")}>Gap Analysis</button>
        <button className="review-button" type="button" aria-pressed={tab === "review"} disabled={!result} onClick={() => setTab("review")}>
          Tailored Diff Review
        </button>
        <button className="review-button" type="button" aria-pressed={tab === "export"} disabled={!review} onClick={() => setTab("export")}>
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
      {tab === "export" && review ? (
        <ResumeExport resume={finalResumePayload(review.finalResumeState)} />
      ) : tab === "review" && result && review ? (
        <DiffReview result={result} review={review}
          onDecision={(id, decision) => commitReview(buildReview(result, analysis.chunks,
            { ...review.decisions, [id]: decision }, review.selectedSkills))}
          onSkill={(keyword, selected) => commitReview(buildReview(result, analysis.chunks,
            review.decisions, selected ? [...review.selectedSkills, keyword] : review.selectedSkills.filter((item) => item !== keyword)))}
          onBulk={(useSuggestions) => commitReview(buildReview(result, analysis.chunks,
            useSuggestions ? {} : Object.fromEntries(reviewItems(result).map(({ id }) => [id, { mode: "original" }])),
            useSuggestions ? result.skills.suggestedAdditions : []))}
        />
      ) : (
        <>
          {!result && (
            <div>
              <button className="primary" type="button" disabled={pending} onClick={generate}>
                Generate Tailored Resume (Anti-Hallucination)
              </button>
              {pending && <p className="mt-2 text-xs text-[var(--muted)]" role="status">Grounding suggestions in your resume…</p>}
              {error && <ErrorBanner message={error} onRetry={pending ? undefined : generate} />}
            </div>
          )}
          <AnalysisResults result={analysis} />
        </>
      )}
    </div>
  );
}
