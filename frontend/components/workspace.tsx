"use client";

import { useEffect, useRef, useState } from "react";
import { checkGuest, checkHealth, submitAnalysis, type GuestSession } from "../lib/api";
import type { AnalysisResult, AnalysisStage } from "../lib/analysis";
import { TailorWorkspace } from "./tailor-workspace";
import { ResumeUpload } from "./resume-upload";

const sampleJd = `Frontend Engineer

Help build accessible web experiences for a growing SaaS product. You’ll develop reusable UI components, collaborate with design and product, and improve performance across our core workflows.

We’re looking for experience with React, TypeScript, Next.js, responsive layouts, REST APIs, Git, and automated testing. Familiarity with Tailwind CSS and accessibility testing is a plus.`;

type Connection = "checking" | "online" | "offline";
type Guest = "checking" | "unavailable" | GuestSession;
type Stage = "uploading" | AnalysisStage;

const stages = [
  ["extracting", "Extracting PDF text..."],
  ["embedding", "Generating vector embeddings..."],
  ["scoring", "Calculating ATS keyword gap..."],
] as const;
const minDescription = 50;
const maxDescription = 20_000;

export function Workspace() {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [connection, setConnection] = useState<Connection>("checking");
  const [guest, setGuest] = useState<Guest>("checking");
  const [retry, setRetry] = useState(0);
  const [guestRefresh, setGuestRefresh] = useState(0);
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    async function refreshHealth() {
      try {
        await checkHealth(controller.signal);
        if (!controller.signal.aborted) setConnection("online");
      } catch {
        if (!controller.signal.aborted) {
          setConnection("offline");
          setGuest("checking");
        }
      }
    }

    void refreshHealth();
    const timer = window.setInterval(refreshHealth, 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [retry]);

  useEffect(() => {
    if (connection !== "online") return;
    const controller = new AbortController();
    void checkGuest(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) setGuest(session);
      })
      .catch(() => {
        if (!controller.signal.aborted) setGuest("unavailable");
      });
    return () => controller.abort();
  }, [connection, retry, guestRefresh]);

  const session = connection === "online" && typeof guest === "object" ? guest : null;
  const guestUnavailable = connection === "offline" || guest === "unavailable";
  const jdText = description.trim();
  const validDescription = jdText.length >= minDescription && jdText.length <= maxDescription;
  const ready = Boolean(file && validDescription && session?.scansRemaining === 1 && !stage);
  const statusLabel = {
    checking: "Checking API connection",
    online: "API connected",
    offline: "API disconnected",
  }[connection];
  const guestLabel = session?.bypassLimit ? "Guest Mode: Local Testing"
    : session ? (session.scansRemaining === 1 ? "Guest Mode: 1 Free Scan Available" : "Guest Mode: 0 Free Scans Available")
    : guestUnavailable ? "Guest Mode: Availability unknown" : "Guest Mode: Checking availability";

  let actionHint = "Add a PDF and a job description of at least 50 characters.";
  if (guestUnavailable) actionHint = "Guest availability could not be checked.";
  else if (session?.scansRemaining === 0) actionHint = "This guest session has no free scans available.";
  else if (ready) actionHint = "Your resume text and job description are sent to Gemini for analysis.";

  async function analyze() {
    if (!file || !session || !ready || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setStage("uploading");

    try {
      const analysis = await submitAnalysis(file, jdText, session.guestId, controller.signal, (progress) => {
        if (!controller.signal.aborted) setStage(progress);
      });
      if (!controller.signal.aborted) setResult(analysis);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "The analysis failed. Try again.");
      }
    } finally {
      activeRequest.current = null;
      if (!controller.signal.aborted) {
        setStage(null);
        setGuest("checking");
        setGuestRefresh((count) => count + 1);
      }
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="site-header">
        <div className="site-width nav-inner">
          <a href="/" className="brand" aria-label="Resume Gap home">
            <span className="brand-mark" aria-hidden="true"><span /></span>
            <span>Resume Gap</span>
          </a>
          <div className="nav-actions">
            <span className="guest-badge" data-available={session?.scansRemaining === 1} role="status">
              <span className="status-dot" aria-hidden="true" />
              {guestLabel}
            </span>
            <button type="button" className="sign-in" disabled title="Account access is coming soon">
              Sign In / Credits
            </button>
          </div>
        </div>
      </header>

      <main className="site-width grow">
        <section className="intro" aria-labelledby="workspace-title">
          <h1 id="workspace-title">Tailor your resume<br className="hidden sm:inline" /> to the role.</h1>
          <p>See how your resume matches the job, which keywords need attention, and which sections support the match.</p>
        </section>

        <div className="workspace-grid items-start">
          <section className="panel" aria-labelledby="input-title">
            <div className="panel-heading">
              <h2 id="input-title">Resume & job description</h2>
              <p>Add the materials you want to compare.</p>
            </div>
            <fieldset disabled={!!stage} className="min-w-0">
              <ResumeUpload file={file} onChange={(nextFile) => {
                if (activeRequest.current) return;
                setFile(nextFile);
                setError("");
              }} />

              <div className="mt-6">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="field-label" htmlFor="job-description">Job description</label>
                  <button type="button" className="text-action" onClick={() => {
                    setDescription(sampleJd);
                    setError("");
                  }}>
                    Load Sample JD
                  </button>
                </div>
                <textarea
                  id="job-description"
                  className="description"
                  value={description}
                  maxLength={maxDescription}
                  placeholder="Paste the responsibilities and requirements from the job posting…"
                  onChange={(event) => {
                    setDescription(event.target.value);
                    setError("");
                  }}
                  aria-describedby="description-count"
                />
                <p className="mt-1 text-right text-xs tabular-nums text-[var(--muted)]" id="description-count">
                  {description.length} {description.length === 1 ? "character" : "characters"}
                </p>
              </div>
            </fieldset>

            <div className="mt-5">
              <button className="primary" type="button" disabled={!ready} onClick={analyze}>
                {stage ? "Analyzing Resume" : "Analyze & Tailor Resume"} <span aria-hidden="true">→</span>
              </button>
              {error && <p className="mt-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
              {!stage && <p className="mt-2.5 text-center text-xs text-[var(--muted)]">{actionHint}</p>}
            </div>
          </section>

          <section className="panel result-panel" aria-labelledby="results-title">
            <div className="panel-heading">
              <h2 id="results-title">{result ? "Resume analysis" : "Analysis preview"}</h2>
              <p>{result ? result.roleTitle + " · Estimated alignment with this job description" : "Compare your resume against the job requirements."}</p>
            </div>
            {result && <div hidden={!!stage}><TailorWorkspace key={result.scanId} analysis={result} /></div>}
            {stage ? (
              <div>
                <p className="mb-3 text-sm font-semibold" role="status">
                  {stage === "uploading" ? "Uploading resume…" : stages.find(([key]) => key === stage)?.[1]}
                </p>
                <ol className="analysis-steps" aria-label="Analysis progress">
                  {stages.map(([key, label], index) => {
                    const current = stages.findIndex(([value]) => value === stage);
                    return (
                      <li key={key} data-state={index < current ? "complete" : index === current ? "active" : "pending"}
                        aria-current={index === current ? "step" : undefined}>
                        <span aria-hidden="true">{index < current ? "✓" : index + 1}</span>{label}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : !result ? (
              <div className="preview-list">
                <div className="preview-item">
                  <div className="preview-copy"><h3>Baseline ATS Score</h3><p>Estimated alignment with the role</p></div>
                  <span className="score" aria-label="Pending score">—<span> / 100</span></span>
                </div>
                <div className="preview-item">
                  <div className="preview-copy"><h3>Matched &amp; Missing Keywords</h3><p>Supported terms and gaps to review</p></div>
                  <div className="preview-chips" aria-hidden="true"><span /><span /></div>
                </div>
                <div className="preview-item">
                  <div className="preview-copy"><h3>Parsed Resume Sections</h3><p>Evidence from your uploaded resume</p></div>
                  <div className="preview-lines" aria-hidden="true"><span /><span /></div>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </main>

      <footer className="site-width footer">
        <p>Your resume is uploaded only when you start a scan.</p>
        <div className="flex items-center gap-2.5">
          <p className="api-status" data-connection={connection} role="status">
            <span className="status-dot" aria-hidden="true" />{statusLabel}
          </p>
          {guestUnavailable && (
            <button type="button" className="text-action" onClick={() => {
              setConnection("checking");
              setGuest("checking");
              setRetry((count) => count + 1);
            }}>Retry</button>
          )}
        </div>
      </footer>
    </div>
  );
}
