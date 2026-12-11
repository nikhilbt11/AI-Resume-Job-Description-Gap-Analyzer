"use client";

import { useEffect, useState } from "react";
import { checkGuest, checkHealth } from "../lib/api";
import { ResumeUpload } from "./resume-upload";

const sampleJd = `Frontend Engineer

Help build accessible web experiences for a growing SaaS product. You’ll develop reusable UI components, collaborate with design and product, and improve performance across our core workflows.

We’re looking for experience with React, TypeScript, Next.js, responsive layouts, REST APIs, Git, and automated testing. Familiarity with Tailwind CSS and accessibility testing is a plus.`;

type Connection = "checking" | "online" | "offline";
type Guest = "checking" | "unavailable" | 0 | 1;

const guestLabel: Record<Guest, string> = {
  1: "Guest Mode: 1 Free Scan Available",
  0: "Guest Mode: 0 Free Scans Available",
  checking: "Guest Mode: Checking availability",
  unavailable: "Guest Mode: Availability unknown",
};

export function Workspace() {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [connection, setConnection] = useState<Connection>("checking");
  const [guest, setGuest] = useState<Guest>("checking");
  const [retry, setRetry] = useState(0);
  const [showReadyMessage, setShowReadyMessage] = useState(false);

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
      .then((remaining) => {
        if (!controller.signal.aborted) setGuest(remaining);
      })
      .catch(() => {
        if (!controller.signal.aborted) setGuest("unavailable");
      });
    return () => controller.abort();
  }, [connection, retry]);

  const guestStatus = connection === "online" ? guest : connection === "offline" ? "unavailable" : "checking";
  const ready = !!file && !!description.trim() && guestStatus === 1;
  const statusLabel = {
    checking: "Checking API connection",
    online: "API connected",
    offline: "API disconnected",
  }[connection];
  let actionHint = "Add a PDF and job description to continue.";
  if (guestStatus === 0) actionHint = "This guest session has no free scans available.";
  if (guestStatus === "unavailable") actionHint = "Guest availability could not be checked.";
  if (ready) actionHint = showReadyMessage ? "Your inputs are ready. Resume analysis is coming in a later update." : "Your inputs are ready.";

  return (
    <div className="flex min-h-screen flex-col">
      <header className="site-header">
        <div className="site-width nav-inner">
          <a href="/" className="brand" aria-label="Resume Gap home">
            <span className="brand-mark" aria-hidden="true"><span /></span>
            <span>Resume Gap</span>
          </a>
          <div className="nav-actions">
            <span className="guest-badge" data-available={guestStatus === 1} role="status">
              <span className="status-dot" aria-hidden="true" />
              {guestLabel[guestStatus]}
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
          <p>See where your resume matches the job, what keywords you’re missing, and how to strengthen your bullets using your real experience.</p>
        </section>

        <div className="workspace-grid">
          <section className="panel" aria-labelledby="input-title">
            <div className="panel-heading">
              <h2 id="input-title">Resume & job description</h2>
              <p>Add the materials you want to compare.</p>
            </div>
            <ResumeUpload file={file} onChange={(nextFile) => {
              setFile(nextFile);
              setShowReadyMessage(false);
            }} />

            <div className="mt-6">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <label className="field-label" htmlFor="job-description">Job description</label>
                <button type="button" className="text-action" onClick={() => {
                  setDescription(sampleJd);
                  setShowReadyMessage(false);
                }}>
                  Load Sample JD
                </button>
              </div>
              <textarea
                id="job-description"
                className="description"
                value={description}
                placeholder="Paste the responsibilities and requirements from the job posting…"
                onChange={(event) => {
                  setDescription(event.target.value);
                  setShowReadyMessage(false);
                }}
                aria-describedby="description-count"
              />
              <p className="mt-1 text-right text-xs tabular-nums text-[var(--muted)]" id="description-count">
                {description.length} {description.length === 1 ? "character" : "characters"}
              </p>
            </div>
          </section>

          <section className="panel result-panel" aria-labelledby="results-title">
            <div className="panel-heading">
              <h2 id="results-title">Analysis preview</h2>
              <p>Your results will appear here after analysis.</p>
            </div>
            <div className="preview-list">
              <div className="preview-item">
                <div className="preview-copy">
                  <h3>ATS Score</h3>
                  <p>Estimated alignment with the role</p>
                </div>
                <span className="score" aria-label="Pending score">—<span> / 100</span></span>
              </div>
              <div className="preview-item">
                <div className="preview-copy">
                  <h3>Missing Keywords</h3>
                  <p>Terms from the job description to review</p>
                </div>
                <div className="preview-chips" aria-hidden="true"><span /><span /></div>
              </div>
              <div className="preview-item">
                <div className="preview-copy">
                  <h3>Rewritten Bullets</h3>
                  <p>Suggestions grounded in your experience</p>
                </div>
                <div className="preview-lines" aria-hidden="true"><span /><span /></div>
              </div>
            </div>
            <div className="mt-auto pt-5">
              <button className="primary" type="button" disabled={!ready} onClick={() => setShowReadyMessage(true)}>
                Analyze & Tailor Resume <span aria-hidden="true">→</span>
              </button>
              <p className="mt-2.5 text-center text-xs text-[var(--muted)]" role="status">{actionHint}</p>
            </div>
          </section>
        </div>
      </main>

      <footer className="site-width footer">
        <p>Your resume stays in this browser while you prepare your inputs.</p>
        <div className="flex items-center gap-2.5">
          <p className="api-status" data-connection={connection} role="status">
            <span className="status-dot" aria-hidden="true" />{statusLabel}
          </p>
          {guestStatus === "unavailable" && (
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
