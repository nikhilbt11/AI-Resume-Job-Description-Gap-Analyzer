"use client";

import Link from "next/link";
import { useState } from "react";
import { BrandMark } from "../../components/brand";
import { beginGoogleOAuth } from "../../lib/account";

export default function LoginPage() {
  const [error, setError] = useState("");
  const available = Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim());

  function start() {
    try {
      beginGoogleOAuth();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Google sign-in is unavailable.");
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <Link href="/" className="login-brand" aria-label="ResumeGap home">
          <BrandMark /><span>ResumeGap</span><small>AI ATS Engine</small>
        </Link>
        <div className="login-heading">
          <p className="eyebrow">Resume intelligence, made simple</p>
          <h1 id="login-title">Sign in to ResumeGap</h1>
          <p>Turn every application into a stronger, ATS-ready submission.</p>
        </div>
        <ul className="login-benefits">
          <li><span aria-hidden="true">✓</span>Free ATS readiness scans</li>
          <li><span aria-hidden="true">✓</span>Saved scan history across devices</li>
          <li><span aria-hidden="true">✓</span>Live PDF and DOCX resume studio</li>
        </ul>
        <button className="google-redirect-button" type="button" disabled={!available} onClick={start}>
          <span className="google-g-mark" aria-hidden="true">G</span>
          {available ? "Continue with Google" : "Google sign-in unavailable"}
        </button>
        {error && <p className="account-error" role="alert">{error}</p>}
        <p className="login-consent">By continuing, you agree to our <Link href="/terms">Terms of Service</Link> and <Link href="/privacy-policy">Privacy Policy</Link>.</p>
      </section>
      <Link href="/" className="login-back" onClick={() => localStorage.setItem("rg_guest_mode", "true")}>
        Continue as Guest
      </Link>
    </main>
  );
}
