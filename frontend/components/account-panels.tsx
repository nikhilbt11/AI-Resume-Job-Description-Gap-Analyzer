"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { GoogleLogin, useGoogleOAuth } from "@react-oauth/google";
import type { AccountSession, SavedScan, ScanListItem } from "../../shared/account.js";
import { authenticateWithGoogle, deleteScan, getScan, listScans } from "../lib/account";
import { ApiError, errorMessage } from "../lib/api";
import { BrandMark } from "./brand";
import { googleSignInEnabled, useGoogleScriptFailure } from "./google-auth-provider";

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

function GoogleOption({ onCredential, onError }: { onCredential: (credential: string) => void; onError: () => void }) {
  const { scriptLoadedSuccessfully } = useGoogleOAuth();
  const failed = useGoogleScriptFailure();
  if (failed) return <p className="account-error" role="status">Google Sign-In could not load. Check your connection and try again.</p>;
  if (!scriptLoadedSuccessfully) return <p className="auth-message" role="status">Loading Google Sign-In…</p>;
  return <GoogleLogin text="continue_with" shape="rectangular" width="240" use_fedcm_for_button
    onSuccess={({ credential }) => { if (credential) onCredential(credential); else onError(); }} onError={onError} />;
}

export function AuthPanel({ onClose, onSignIn, existingToken }: {
  onClose: () => void; onSignIn: (session: AccountSession) => void; existingToken?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function signIn(credential: string) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    try {
      const session = await authenticateWithGoogle(credential, controller.signal, existingToken);
      if (!controller.signal.aborted) onSignIn(session);
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure, "Google sign-in failed. Try again."));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <Panel title={existingToken ? "Link your Google account" : "Sign in with Google"} className="auth-panel" onClose={onClose}>
      <div className="google-auth-card" aria-busy={pending}>
        <BrandMark />
        <p>{existingToken ? "Choose the Google account that matches your ResumeGap email to keep your credits and scan history." :
          "Sign in with Google to get free resume tailoring credits, save scan history, and export ATS-ready PDF & Word files."}</p>
        {googleSignInEnabled ? (
          <div className="google-option" inert={pending}>
            <GoogleOption onCredential={signIn} onError={() => setError("Google sign-in could not complete. Try again.")} />
          </div>
        ) : <p className="auth-message" role="status">Google sign-in is currently unavailable. You can still use Guest Mode.</p>}
        {googleSignInEnabled && <p className="auth-message auth-consent">By continuing, you agree to our{" "}
          <Link href="/terms" target="_blank" rel="noopener noreferrer">Terms of Service</Link> and{" "}
          <Link href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>.
        </p>}
        {pending && <p className="auth-message" role="status">Signing in with Google…</p>}
        {error && <p className="account-error" role="alert">{error}</p>}
        <p className="auth-message">Verified Google accounts only • No passwords to remember</p>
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
            <p>{scan.mode === "general" ? "ATS Readiness & Generator" : "Target Job"}</p>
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
