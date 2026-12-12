"use client";

import { creditPacks } from "../lib/pricing";
import { CreditPackCard } from "./credit-pack-card";

const trustCopy = "One-time UPI / Card payment • No auto-debit subscription • Credits never expire • Free re-edits & PDF/DOCX re-downloads on unlocked scans";

export function PricingSection({ onChoosePack }: { onChoosePack: () => void }) {
  return (
    <section className="pricing-section" id="pricing" aria-labelledby="pricing-title">
      <div className="section-heading">
        <p className="eyebrow">Free to start · Pay once when you need more</p>
        <h2 id="pricing-title">Free ATS Audit &amp; One-Time Credit Packs</h2>
        <p>Get a clear ATS score and fix resume gaps with no subscription or auto-debit.</p>
      </div>
      <article className="free-tier-card">
        <div>
          <p className="pricing-badge"><span className="pack-badge">Included</span></p>
          <h3>Free ATS Audit &amp; Score</h3>
          <p className="pack-price"><strong>₹0</strong> · No credit card required</p>
          <p>Start with one free ATS readiness scan, including a full score breakdown, parser hygiene check, and keyword gap analysis.</p>
        </div>
        <a className="review-button" href="#resume-inputs">Start your free audit</a>
      </article>
      <h3 className="pricing-packs-heading">One-Time INR Credit Packs</h3>
      <ul className="credit-pack-list landing-credit-pack-list">
        {creditPacks.map((pack) => <CreditPackCard key={pack.id} pack={pack} buttonLabel="Choose pack"
          onSelect={onChoosePack} />)}
      </ul>
      <p className="pricing-trust-cues">{trustCopy}</p>
    </section>
  );
}
