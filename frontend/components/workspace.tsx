"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ScanMode } from "../../shared/tailor.js";
import type { AccountSession, SavedScan, TailorCompletion } from "../../shared/account.js";
import { freeTrialLimitMessage, logout, restoreSession } from "../lib/account";
import { readSession, sameLogin, subscribeToSession, writeSession } from "../lib/account-session";
import { ApiError, checkGuest, checkHealth, errorMessage, submitAnalysis, type GuestSession } from "../lib/api";
import type { AnalysisResult, AnalysisStage } from "../lib/analysis";
import {
  loadActiveScan, readGuestWorkspace, readScanTab, rememberActiveScan, rememberScanTab,
  setScanUrl, writeGuestWorkspace, type GuestWorkspace,
} from "../lib/workspace-session";
import { HistoryPanel } from "./account-panels";
import { AtsProgressCard } from "./ats-progress-card";
import { BrandMark } from "./brand";
import { CreditPacks } from "./credit-packs";
import { ErrorBanner } from "./error-banner";
import { LegalLinks } from "./legal-links";
import { PricingSection } from "./pricing-section";
import { TailorWorkspace } from "./tailor-workspace";
import { ResumeUpload } from "./resume-upload";
import { faqItems } from "../lib/seo-content";

const sampleJd = `Frontend Engineer

Help build accessible web experiences for a growing SaaS product. You’ll develop reusable UI components, collaborate with design and product, and improve performance across our core workflows.

We’re looking for experience with React, TypeScript, Next.js, responsive layouts, REST APIs, Git, and automated testing. Familiarity with Tailwind CSS and accessibility testing is a plus.`;

type Connection = "checking" | "online" | "offline";
type Guest = "checking" | "unavailable" | GuestSession;
type Stage = "uploading" | AnalysisStage;

const minDescription = 50;
const maxDescription = 20_000;

export function Workspace() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ScanMode>("job_match");
  const [description, setDescription] = useState("");
  const [connection, setConnection] = useState<Connection>("checking");
  const [guest, setGuest] = useState<Guest>("checking");
  const [guestError, setGuestError] = useState("");
  const [retry, setRetry] = useState(0);
  const [guestRefresh, setGuestRefresh] = useState(0);
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [account, setAccount] = useState<AccountSession | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [dialog, setDialog] = useState<"history" | "credits" | null>(null);
  const [saved, setSaved] = useState<SavedScan | undefined>();
  const [savedId, setSavedId] = useState<string | undefined>();
  const [view, setView] = useState(0);
  const [inputsCollapsed, setInputsCollapsed] = useState(false);
  const [guestStart, setGuestStart] = useState<GuestWorkspace>();
  const accountRef = useRef<AccountSession | null>(null);
  const guestWorkspace = useRef<GuestWorkspace | null>(null);
  const activeRestore = useRef<AbortController | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const engineering = useRef<HTMLDetailsElement>(null);
  const resultPanel = useRef<HTMLElement>(null);
  const router = useRouter();

  useEffect(() => () => {
    activeRequest.current?.abort();
    activeRestore.current?.abort();
  }, []);
  useEffect(() => {
    router.prefetch("/login");
  }, [router]);
  useEffect(() => {
    const closeOnDesktop = () => {
      if (window.innerWidth >= 768) setMobileMenuOpen(false);
    };
    window.addEventListener("resize", closeOnDesktop);
    return () => window.removeEventListener("resize", closeOnDesktop);
  }, []);
  useEffect(() => {
    if (stage && window.matchMedia("(max-width: 700px)").matches) {
      resultPanel.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [stage]);
  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const measure = () => shell.current?.style.setProperty("--header-height", element.offsetHeight + "px");
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const resetResult = useCallback(() => {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setResult(null);
    setSaved(undefined);
    setSavedId(undefined);
    setGuestStart(undefined);
    setStage(null);
    setError("");
    setInputsCollapsed(false);
  }, []);

  const applyAccount = useCallback((next: AccountSession | null) => {
    accountRef.current = next;
    setAccount(next);
  }, []);

  useEffect(() => subscribeToSession(() => {
    const previous = accountRef.current;
    const next = readSession();
    if (!previous && activeRestore.current) return;
    applyAccount(next);
    if (previous?.user.id === next?.user.id) return;
    activeRestore.current?.abort();
    resetResult();
    guestWorkspace.current = null;
    writeGuestWorkspace(null);
    if (previous) {
      setScanUrl(null);
      setFile(null);
      setDescription("");
    }
    setConfirmation("");
    setRestoreError("");
    setSignOutError("");
    setGuest("checking");
    setDialog(null);
    setRestoring(!!next);
    if (next) setRestoreAttempt((attempt) => attempt + 1);
  }), [applyAccount, resetResult]);

  const showSavedScan = useCallback((scan: SavedScan, userId: string) => {
    resetResult();
    setFile(null);
    setMode(scan.analysis.mode ?? "job_match");
    setDescription(scan.jdText);
    setResult(scan.analysis);
    setSaved(scan);
    setSavedId(scan.id);
    setView((current) => current + 1);
    rememberActiveScan(userId, scan.id);
  }, [resetResult]);

  const restoreSavedScan = useCallback(async (session: AccountSession, signal: AbortSignal) => {
    const scan = await loadActiveScan(session.token, session.user.id, signal);
    if (signal.aborted) return;
    if (scan) showSavedScan(scan, session.user.id);
    else setScanUrl(null);
  }, [showSavedScan]);

  useEffect(() => {
    const controller = new AbortController();
    activeRestore.current = controller;
    const hadLocalSession = Boolean(readSession());
    async function restore() {
      if (!hadLocalSession) setRestoring(false);
      try {
        const session = await restoreSession(controller.signal);
        if (controller.signal.aborted) return;
        applyAccount(session);
        if (session) {
          await restoreSavedScan(session, controller.signal);
        } else {
          const guest = readGuestWorkspace();
          if (!guest) return;
          guestWorkspace.current = guest;
          setGuestStart(guest);
          setResult(guest.analysis);
          setMode(guest.analysis.mode ?? "job_match");
          setDescription(guest.jdText);
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (hadLocalSession) setRestoreError(errorMessage(failure, "The previous workspace could not be restored."));
      } finally {
        if (activeRestore.current === controller) activeRestore.current = null;
        if (!controller.signal.aborted) setRestoring(false);
      }
    }
    void restore();
    return () => controller.abort();
  }, [applyAccount, restoreSavedScan, restoreAttempt]);

  const token = account?.token;

  useEffect(() => {
    const controller = new AbortController();
    async function refreshHealth() {
      try {
        await checkHealth(controller.signal);
        if (!controller.signal.aborted) {
          setConnectionError("");
          setConnection("online");
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setConnectionError(errorMessage(failure, "The analysis API is unavailable."));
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
    if (connection !== "online" || token || restoring) return;
    setGuestError("");
    const controller = new AbortController();
    void checkGuest(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) {
          setGuestError("");
          setGuest(session);
        }
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setGuestError(errorMessage(failure, "Guest availability could not be checked."));
          setGuest("unavailable");
        }
      });
    return () => controller.abort();
  }, [connection, retry, guestRefresh, token, restoring]);

  const session = connection === "online" && typeof guest === "object" ? guest : null;
  const guestUnavailable = connection === "offline" || guest === "unavailable";
  const general = mode === "general";
  const jdText = general ? "" : description.trim();
  const validDescription = general || (jdText.length >= minDescription && jdText.length <= maxDescription);
  const hasCredit = Boolean(account && (account.user.credits > 0 || account.user.bypassLimit));
  const trialCapped = !!account?.user.freeTrialCapped && account.user.credits === 0;
  const ready = Boolean(file && validDescription && connection === "online" && !restoring &&
    (account ? hasCredit : session?.scansRemaining === 1) && !stage);
  const statusLabel = {
    checking: "Checking API connection",
    online: "API connected",
    offline: "API disconnected",
  }[connection];
  const guestLabel = session?.bypassLimit ? "Guest Mode: Local Testing"
    : session ? (session.scansRemaining === 1 ? "Guest Mode: 1 Free Scan Available" : "Guest Mode: 0 Free Scans Available")
    : guestUnavailable ? (guestError ? "Guest Mode unavailable" : "Guest Mode: Availability unknown") : "Guest Mode: Checking availability";

  let actionHint = general ? "Add a PDF to audit your resume for ATS readiness." : "Add a PDF and a job description of at least 50 characters.";
  if (trialCapped) actionHint = freeTrialLimitMessage;
  else if (account && !hasCredit) actionHint = "You need one credit to complete a scan.";
  else if (!account && guestUnavailable) actionHint = guestError || "Guest availability could not be checked.";
  else if (!account && session?.scansRemaining === 0) actionHint = "Create an account to get 3 free credits.";
  else if (ready) actionHint = "Your resume text and job description are sent to Gemini for analysis.";

  async function signOut() {
    if (!token || signingOut) return;
    setSigningOut(true);
    setSignOutError("");
    try {
      await logout(token);
    } catch (failure) {
      setSignOutError(errorMessage(failure, "Could not sign out. Try again."));
    } finally {
      setSigningOut(false);
    }
  }

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  function goToLogin() {
    closeMobileMenu();
    router.push("/login");
  }

  function startNewScan() {
    activeRestore.current?.abort();
    if (account) rememberActiveScan(account.user.id, null);
    else setScanUrl(null);
    guestWorkspace.current = null;
    writeGuestWorkspace(null);
    resetResult();
    setRestoring(false);
    setRestoreError("");
    setFile(null);
    setDescription("");
  }

  function updateGuestWorkspace(patch: Partial<GuestWorkspace>) {
    if (account || !guestWorkspace.current || guestWorkspace.current.analysis.scanId !== result?.scanId) return;
    guestWorkspace.current = { ...guestWorkspace.current, ...patch };
    writeGuestWorkspace(guestWorkspace.current);
  }

  const updateCredits = useCallback((credits: number) => {
    const current = readSession();
    if (token && current && sameLogin(token, current.token) && current.user.credits !== credits) {
      writeSession({ ...current, user: { ...current.user, credits } });
    }
  }, [token]);

  function confirmPurchase(credits: number, added: number) {
    updateCredits(credits);
    setDialog(null);
    setConfirmation(added + " credits added. Your balance is " + credits + ".");
  }

  function handleAccountError(failure: unknown) {
    if (!(failure instanceof ApiError)) return;
    if (failure.code === "GUEST_LIMIT_REACHED") {
      goToLogin();
      setGuestRefresh((count) => count + 1);
    } else if (failure.code === "INSUFFICIENT_CREDITS" && account) {
      updateCredits(0);
      setDialog("credits");
    }
  }

  function completeTailoring(completed: TailorCompletion) {
    if (account) {
      setSavedId(completed.savedScanId);
      if (completed.savedScanId) {
        rememberActiveScan(account.user.id, completed.savedScanId);
        rememberScanTab(completed.savedScanId, "review");
      }
      const credits = completed.credits;
      if (credits !== undefined) {
        updateCredits(credits);
      }
    } else {
      updateGuestWorkspace({ tailoredResult: completed, tab: "review" });
      setGuestRefresh((count) => count + 1);
    }
  }

  function openScan(scan: SavedScan) {
    if (!account) return;
    activeRestore.current?.abort();
    setRestoring(false);
    setRestoreError("");
    showSavedScan(scan, account.user.id);
    setDialog(null);
  }

  async function analyze() {
    const owner = account ? { token: account.token } : session ? { guestId: session.guestId } : null;
    if (!file || !owner || !ready || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setError("");
    setStage("uploading");

    try {
      const analysis = await submitAnalysis(file, jdText, mode, owner, controller.signal, (progress) => {
        if (!controller.signal.aborted) setStage(progress);
      });
      if (!controller.signal.aborted) {
        setSaved(undefined);
        setSavedId(undefined);
        setGuestStart(undefined);
        setResult(analysis);
        if (!account) {
          guestWorkspace.current = { analysis, jdText, tab: "gap" };
          writeGuestWorkspace(guestWorkspace.current);
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(errorMessage(failure, "The analysis failed. Try again."));
        handleAccountError(failure);
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      if (!controller.signal.aborted) {
        setStage(null);
        if (!account) setGuestRefresh((count) => count + 1);
      }
    }
  }

  function retryConnection() {
    setConnection("checking");
    setGuest("checking");
    setRetry((count) => count + 1);
  }

  return (
    <div className="flex min-h-screen flex-col" ref={shell}>
      <header className="site-header" ref={header}>
        <div className="site-width nav-inner">
          <a href="/" className="brand" aria-label="ResumeGap home">
            <BrandMark />
            <span>ResumeGap</span>
            <span className="engine-pill">AI ATS Engine</span>
          </a>
          <nav className="site-navigation" aria-label="Product navigation">
            <a href="#how-it-works" onClick={() => { if (engineering.current) engineering.current.open = true; }}>How It Works</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <div className="nav-actions">
            {account ? (
              <>
                <span className="guest-badge" data-available={hasCredit} role="status">
                  <span className="status-dot" aria-hidden="true" />
                  {account.user.credits} {account.user.credits === 1 ? "credit" : "credits"}
                </span>
                <button type="button" className="sign-in" onClick={() => setDialog("credits")}>+ Buy Credits</button>
                <button type="button" className="sign-in" onClick={() => setDialog("history")}>My Scans</button>
                <details className="account-menu">
                  <summary aria-label="Account menu">
                    {Array.from(account.user.name.trim()).slice(0, 1).join("").toUpperCase()}
                    {account.user.avatarUrl && (
                      <img key={account.user.avatarUrl} src={account.user.avatarUrl} alt="" className="account-avatar"
                        width={32} height={32} referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.hidden = true; }} />
                    )}
                  </summary>
                  <div>
                    <strong>{account.user.name}</strong><p>{account.user.email}</p>
                    {account.user.needsGoogleLink && (
                      <button type="button" className="text-action block mb-2" onClick={goToLogin}>Link Google account</button>
                    )}
                    <button type="button" className="text-action" disabled={signingOut} onClick={signOut}>
                      {signingOut ? "Signing out…" : "Logout"}
                    </button>
                    {signOutError && <p role="alert">{signOutError}</p>}
                  </div>
                </details>
              </>
            ) : (
              <>
                <span className="guest-badge" data-available={session?.scansRemaining === 1} role="status">
                  <span className="status-dot" aria-hidden="true" />
                  {restoring ? "Checking account" : guestLabel}
                </span>
                <button type="button" className="sign-in" disabled={restoring} onClick={goToLogin}>
                  Sign In
                </button>
              </>
            )}
          </div>
          <div className="mobile-actions">
            {account ? (
              <>
                <button type="button" className="mobile-credit-pill" onClick={() => { closeMobileMenu(); setDialog("credits"); }}>
                  <span className="status-dot" aria-hidden="true" /> {account.user.credits} {account.user.credits === 1 ? "credit" : "credits"}<span aria-hidden="true">+</span>
                </button>
                <button type="button" className="mobile-avatar" aria-label="Open account menu" onClick={() => setMobileMenuOpen((open) => !open)}>
                  {Array.from(account.user.name.trim()).slice(0, 1).join("").toUpperCase()}
                  {account.user.avatarUrl && <img src={account.user.avatarUrl} alt="" className="account-avatar" width={32} height={32} referrerPolicy="no-referrer" />}
                </button>
              </>
            ) : (
              <button type="button" className="mobile-sign-in" disabled={restoring} onClick={goToLogin}>Sign In</button>
            )}
            <button type="button" className="mobile-menu-toggle" aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"} onClick={() => setMobileMenuOpen((open) => !open)}>
              {mobileMenuOpen ? "✕" : "☰"}
            </button>
          </div>
        </div>
        {mobileMenuOpen && <div className="mobile-menu" id="mobile-navigation">
          <nav aria-label="Mobile product navigation">
            <a href="#how-it-works" onClick={() => { closeMobileMenu(); if (engineering.current) engineering.current.open = true; }}>How It Works</a>
            <button type="button" onClick={() => { closeMobileMenu(); setDialog("credits"); }}>Pricing</button>
            {account && <>
              <button type="button" onClick={() => { closeMobileMenu(); setDialog("history"); }}>My Scans</button>
              <button type="button" onClick={() => { closeMobileMenu(); setDialog("credits"); }}>+ Buy Credits</button>
            </>}
          </nav>
          {!account && <div className="mobile-guest-actions">
            <span className="guest-badge" data-available={session?.scansRemaining === 1} role="status">
              <span className="status-dot" aria-hidden="true" /> {restoring ? "Checking account" : guestLabel}
            </span>
            <button type="button" className="primary" disabled={restoring} onClick={goToLogin}>
              Continue with Google
            </button>
          </div>}
          {account && <button type="button" className="mobile-logout" disabled={signingOut} onClick={() => { closeMobileMenu(); void signOut(); }}>
            {signingOut ? "Signing out…" : "Logout"}
          </button>}
        </div>}
      </header>

      <main className="site-width grow">
        <section className="intro hero-strip" data-compact={!!result} aria-labelledby="workspace-title">
          <h1 id="workspace-title">{result ? "Resume workspace" : "Tailor your resume to the role."}</h1>
          {!result && <>
            <p>Find the gaps between your resume and the job description, review grounded edits, and export your application.</p>
            <ul className="hero-capabilities">
              <li>Semantic RAG Matching</li><li>Anti-Hallucination Guardrails</li><li>ATS PDF &amp; DOCX Export</li>
            </ul>
          </>}
        </section>

        <div className="workspace-view gap-2">
          <button type="button" className="review-button" disabled={restoring && !account} onClick={startNewScan}>New Scan</button>
          {result && <button type="button" className="review-button" aria-controls="resume-inputs" aria-expanded={!inputsCollapsed}
            onClick={() => setInputsCollapsed((previous) => !previous)}>{inputsCollapsed ? "Show inputs" : "Hide inputs"}</button>}
        </div>
        <div className="workspace-grid items-start" data-results={!!result} data-focus={inputsCollapsed}>
          <section className="panel input-panel" id="resume-inputs" hidden={inputsCollapsed} aria-labelledby="input-title">
            <div className="panel-heading">
              <h2 id="input-title">Resume & job description</h2>
              <p>{general ? "Assess ATS readiness for your primary role." : "Compare your resume with a specific job posting."}</p>
            </div>
            <fieldset disabled={!!stage} className="min-w-0">
              <div className="scan-mode" role="group" aria-label="Resume analysis mode">
                {([["job_match", "Target a Specific Job"], ["general", "ATS Readiness & Generator"]] as const).map(([value, label]) => (
                  <button type="button" key={value} aria-pressed={mode === value} onClick={() => { setMode(value); setError(""); }}>{label}</button>
                ))}
              </div>
              <ResumeUpload file={file} onChange={(nextFile) => {
                if (activeRequest.current) return;
                setFile(nextFile);
                setError("");
              }} />

              {!general && <div className="mt-6">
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
              </div>}
            </fieldset>

            <div className="mt-5">
              <button className="primary" type="button" disabled={!ready} onClick={analyze}>
                {stage ? <><span className="progress-spinner" aria-hidden="true" /> Scanning Resume...</> : general ? "Optimize Resume for ATS" : "Analyze & Tailor Resume"} {!stage && <span aria-hidden="true">→</span>}
              </button>
              {error && <ErrorBanner message={error} onRetry={ready ? analyze : undefined} />}
              {connection === "offline" && <ErrorBanner message={connectionError || "The analysis API is offline."} onRetry={retryConnection} />}
              {account && (!hasCredit || trialCapped) && (
                <button className="text-action mt-2" type="button" onClick={() => setDialog("credits")}>Buy credits to continue</button>
              )}
              {!stage && <p className="mt-2.5 text-center text-xs text-[var(--muted)]" role={trialCapped ? "status" : undefined}>{actionHint}</p>}
            </div>
          </section>

          <section className="panel result-panel" ref={resultPanel} aria-labelledby="results-title">
            <div className="panel-heading">
              <h2 id="results-title">{result?.mode === "general" ? "Enterprise ATS Parsing & Ranking Simulation" : result ? "Resume analysis" : "Analysis preview"}</h2>
              <p>{result ? result.roleTitle + (result.mode === "general" ? " · ATS Readiness & Generator" : " · Estimated alignment with this job description")
                : general ? "See how your resume scores on five ATS readiness criteria." : "Compare your resume against the job requirements."}</p>
            </div>
            {result && <div hidden={!!stage}><TailorWorkspace key={result.scanId + "-" + view} analysis={result} token={token} saved={saved}
              guest={guestStart} initialTab={saved ? readScanTab(saved.id) : undefined}
              onComplete={completeTailoring} onAccountError={handleAccountError}
              onGuestReview={(review) => updateGuestWorkspace({ review })}
              onGuestDraft={(draft) => updateGuestWorkspace({ draft })}
              onTabChange={(tab) => {
                if (account && savedId) rememberScanTab(savedId, tab);
                else updateGuestWorkspace({ tab });
              }} /></div>}
            {restoreError && <ErrorBanner message={restoreError} onRetry={() => {
              setRestoreError("");
              setRestoring(true);
              setRestoreAttempt((attempt) => attempt + 1);
            }} />}
            {stage ? (
              <AtsProgressCard operation="analysis" backendStage={stage === "uploading" ? undefined : stage} />
            ) : restoring && !result ? <p className="text-sm text-[var(--muted)]" role="status">Restoring your workspace…</p>
              : !result && !restoreError ? (
              <div className="preview-list">
                <div className="preview-item">
                  <div className="preview-copy"><h3>Baseline ATS Score</h3><p>{general ? "Estimated ATS readiness" : "Estimated alignment with the role"}</p></div>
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
        <section className="how-it-works-section" aria-labelledby="how-it-works-heading">
          <h2 id="how-it-works-heading">How It Works</h2>
          <details className="engineering-notes" id="how-it-works" ref={engineering}>
            <summary>How ResumeGap checks and improves your resume</summary>
            <dl>
              <div><dt>RAG embeddings</dt><dd>Match job requirements to relevant passages in your resume, including related wording.</dd></div>
              <div><dt>Anti-hallucination grounding</dt><dd>Check suggested edits against your resume evidence before you review them.</dd></div>
              <div><dt>ATS export</dt><dd>Download your reviewed resume as a single-column, selectable-text PDF or Word document.</dd></div>
            </dl>
            <p className="scoring-explainer">The ATS audit weighs hard skills, responsibility fit, evidence placement, title alignment, bullet impact, and formatting. Missing must-have skills get separate knockout alerts.</p>
          </details>
        </section>

        <PricingSection onChoosePack={() => setDialog("credits")} />

        <section className="faq-section" aria-labelledby="faq-heading">
          <h2 id="faq-heading">ATS Resume Checker FAQs</h2>
          <div className="faq-list">
            {faqItems.map(({ question, answer }) => (
              <article className="faq-item" key={question}>
                <h3>{question}</h3>
                <p>{answer}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-width">
          <div className="footer-columns">
            <div><a href="/" className="brand"><BrandMark /> ResumeGap</a><p>Analyze your resume against a specific role, review grounded edits, and export your application.</p></div>
            <nav aria-label="Footer product links">
              <h2>Product</h2><a href="/">Gap Analyzer</a><a href="#pricing">Pricing</a>
              <a href="#how-it-works" onClick={() => { if (engineering.current) engineering.current.open = true; }}>How RAG Scoring Works</a>
            </nav>
            <div><h2>Technology</h2><p>Powered by Semantic Embeddings &amp; Grounded AI</p><p>Your resume is uploaded when you start a scan.</p></div>
            <LegalLinks />
          </div>
        <div className="footer">
          <p>© 2026 ResumeGap</p>
          <div className="flex items-center gap-2.5">
          <p className="api-status" data-connection={connection} role="status">
            <span className="status-dot" aria-hidden="true" />{statusLabel}
          </p>
          {(connection === "offline" || (!account && guestUnavailable)) && (
            <button type="button" className="text-action" onClick={retryConnection}>Retry</button>
          )}
          </div>
        </div>
        </div>
      </footer>
      {dialog === "credits" && (
        <CreditPacks account={account} onClose={() => setDialog(null)}
          onSignIn={goToLogin} onBalance={updateCredits}
          onPurchased={confirmPurchase} onAccountError={handleAccountError} />
      )}
      {dialog === "history" && account && (
        <HistoryPanel token={account.token} onClose={() => setDialog(null)} onOpen={openScan}
          onDeleted={(id) => { if (savedId === id) startNewScan(); }} />
      )}
      {confirmation && (
        <div className="confirmation-toast">
          <p role="status">{confirmation}</p>
          <button className="text-action" type="button" onClick={() => setConfirmation("")}>Dismiss</button>
        </div>
      )}
    </div>
  );
}
