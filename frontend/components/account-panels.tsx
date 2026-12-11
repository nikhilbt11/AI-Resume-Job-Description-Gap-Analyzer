"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AccountSession, SavedScan, ScanListItem } from "../../shared/account.js";
import { authenticate, deleteScan, getScan, listScans } from "../lib/account";
import { ApiError } from "../lib/api";
import { BrandMark } from "./brand";

export function Panel({ title, onClose, children, suspended = false, className }: {
  title: string; onClose: () => void; children: ReactNode; suspended?: boolean; className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!suspended) element?.showModal();
    return () => element?.close();
  }, [suspended]);
  return (
    <dialog ref={dialog} className={["account-panel", className].filter(Boolean).join(" ")} aria-label={title} onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}>
      <div className="account-panel-heading">
        <h2>{title}</h2>
        <button className="review-button" type="button" onClick={onClose} aria-label={"Close " + title}>Close</button>
      </div>
      {children}
    </dialog>
  );
}

export function AuthPanel({ initialMode, onClose, onSignIn, guestLimit }: {
  guestLimit: boolean; initialMode: "login" | "register"; onClose: () => void; onSignIn: (session: AccountSession) => void;
}) {
  const [mode, setMode] = useState(initialMode);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const fields = new FormData(event.currentTarget);
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPending(true);
    try {
      const session = await authenticate(mode, {
        name: mode === "register" ? String(fields.get("name") ?? "") : undefined,
        email: String(fields.get("email") ?? ""),
        password: String(fields.get("password") ?? ""),
      }, controller.signal);
      if (!controller.signal.aborted) onSignIn(session);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Sign-in failed.");
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <Panel title="Your account" className="auth-panel" onClose={onClose}>
      <div className="auth-layout">
        <aside className="auth-overview">
          <span className="auth-brand"><BrandMark /> ResumeGap</span>
          <h3>3 free tailoring credits on signup</h3>
          <p>See which job requirements your resume covers, then review grounded edits before you export.</p>
          <div className="auth-example">
            <p>Sample ATS alignment</p>
            <strong>71% <span aria-hidden="true">→</span> 84%</strong>
            <span>+13 percentage points</span>
          </div>
        </aside>
        <div className="auth-fields">
          {guestLimit && <p className="auth-message">Sign up free to get 3 more resume tailoring credits!</p>}
          <div className="review-controls" role="group" aria-label="Account action">
            <button className="review-button" type="button" aria-pressed={mode === "login"} disabled={pending}
              onClick={() => { setMode("login"); setError(""); setShowPassword(false); }}>Login</button>
            <button className="review-button" type="button" aria-pressed={mode === "register"} disabled={pending}
              onClick={() => { setMode("register"); setError(""); setShowPassword(false); }}>Register</button>
          </div>
          <form className="account-form" aria-busy={pending} onSubmit={submit}>
            {mode === "register" && <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>}
            <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
            <label htmlFor="account-password">Password</label>
            <div className="password-field">
              <input key={mode} id="account-password" name="password" type={showPassword ? "text" : "password"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={8} maxLength={72} aria-describedby={error ? "account-form-error" : undefined} required />
              <button type="button" className="text-action" onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {error && <p id="account-form-error" className="account-error" role="alert">{error}</p>}
            <button className="primary" type="submit" disabled={pending}>
              {pending && <span className="export-spinner" aria-hidden="true" />}
              {pending ? "Please wait…" : mode === "register" ? "Create Account · 3 Free Credits" : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </Panel>
  );
}

export function HistoryPanel({ token, onClose, onOpen, onDeleted, onExpired }: {
  token: string; onClose: () => void; onOpen: (scan: SavedScan) => void; onDeleted: (id: string) => void; onExpired: () => void;
}) {
  const [items, setItems] = useState<ScanListItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listScans(token, controller.signal).then((scans) => {
      if (!controller.signal.aborted) setItems(scans);
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(failure instanceof Error ? failure.message : "Could not load scans.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => { controller.abort(); request.current?.abort(); };
  }, [token, onExpired]);

  async function manage(id: string, remove: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSelected(id);
    setError("");
    try {
      if (remove) {
        await deleteScan(token, id, controller.signal);
        if (!controller.signal.aborted) {
          setItems((current) => current?.filter((item) => item.id !== id) ?? []);
          setConfirm("");
          onDeleted(id);
        }
      } else {
        const scan = await getScan(token, id, controller.signal);
        if (!controller.signal.aborted) onOpen(scan);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof ApiError && failure.status === 401) onExpired();
        else setError(failure instanceof Error ? failure.message : "Could not update the scan.");
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setSelected("");
    }
  }

  return (
    <Panel title="My Scans" onClose={onClose}>
      {loading && <p role="status">Loading scans…</p>}
      {error && <p className="account-error" role="alert">{error}</p>}
      {items?.length === 0 && <p>Completed scans will appear here.</p>}
      {!!items?.length && <ul className="scan-history">
        {items.map((scan) => (
          <li key={scan.id}>
            <h3>{scan.roleTitle}{scan.companyOrTag && " · " + scan.companyOrTag}</h3>
            <p>{scan.baselineScore}% baseline · {scan.projectedScore}% projected · {new Date(scan.createdAt).toLocaleDateString()}</p>
            <div className="review-controls">
              <button type="button" className="review-button" disabled={!!selected} onClick={() => manage(scan.id, false)}>
                {selected === scan.id && confirm !== scan.id ? "Opening…" : "Open scan"}
              </button>
              {confirm === scan.id ? <>
                <button type="button" className="review-button scan-delete" disabled={!!selected} onClick={() => manage(scan.id, true)}>
                  {selected === scan.id ? "Deleting…" : "Confirm delete"}
                </button>
                <button type="button" className="review-button" disabled={!!selected} onClick={() => setConfirm("")}>Cancel</button>
              </> : <button type="button" className="review-button" disabled={!!selected} onClick={() => setConfirm(scan.id)}>Delete</button>}
            </div>
          </li>
        ))}
      </ul>}
    </Panel>
  );
}
