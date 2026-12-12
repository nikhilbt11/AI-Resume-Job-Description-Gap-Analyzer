"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { completeGoogleOAuth } from "../../../lib/account";
import { readSession } from "../../../lib/account-session";

export default function LoginCallbackPage() {
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // OAuth authorization codes are single-use; let the request survive Strict Mode's effect replay.
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const providerError = params.get("error");
    if (providerError) {
      setError("Google sign-in was cancelled. You can try again.");
      return;
    }
    const code = params.get("code");
    if (!code) {
      setError("Google did not return an authorization code. Start again.");
      return;
    }
    const controller = new AbortController();
    void completeGoogleOAuth(code, params.get("state"), controller.signal, readSession()?.token)
      .then(() => window.location.replace("/"))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Google sign-in failed. Start again.");
      });
  }, []);

  return (
    <main className="login-page">
      <section className="login-card login-callback-card" aria-live="polite">
        <p className="eyebrow">ResumeGap</p>
        <h1>{error ? "Sign-in needs another try" : "Completing your sign-in…"}</h1>
        {error ? <>
          <p className="account-error" role="alert">{error}</p>
          <Link className="primary login-retry" href="/login">Back to Login</Link>
        </> : <span className="progress-spinner callback-spinner" aria-label="Signing in" />}
      </section>
    </main>
  );
}
