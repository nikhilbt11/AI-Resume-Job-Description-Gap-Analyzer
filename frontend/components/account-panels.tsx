"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AccountSession, SavedScan, ScanListItem } from "../../shared/account.js";
import { authenticate, deleteScan, getScan, listScans } from "../lib/account";
import { ApiError } from "../lib/api";

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="account-panel" aria-label={title} onCancel={(event) => {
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
    <Panel title="Your account" onClose={onClose}>
      {guestLimit && <p>Sign up free to get 3 more resume tailoring credits!</p>}
      <div className="review-controls" role="group" aria-label="Account action">
        <button className="review-button" type="button" aria-pressed={mode === "login"} disabled={pending}
          onClick={() => { setMode("login"); setError(""); }}>Login</button>
        <button className="review-button" type="button" aria-pressed={mode === "register"} disabled={pending}
          onClick={() => { setMode("register"); setError(""); }}>Register</button>
      </div>
      <form className="account-form" onSubmit={submit}>
        {mode === "register" && <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
        <label>Password<input key={mode} name="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"}
          minLength={8} maxLength={72} required /></label>
        {error && <p className="account-error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Please wait…" : mode === "register" ? "Create Account · 3 Free Credits" : "Sign In"}
        </button>
      </form>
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

export function CreditsPanel({ onClose }: { onClose: () => void }) {
  return <Panel title="Credit packs" onClose={onClose}><p>Credit packs will be available when checkout opens.</p></Panel>;
}
