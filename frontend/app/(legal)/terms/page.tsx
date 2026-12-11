import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The rules for using ResumeGap, reviewing AI suggestions, and spending digital credits.",
};

export default function Terms() {
  return (
    <article>
      <h1>Terms of Service</h1>
      <p className="legal-date">Effective December 12, 2026</p>
      <p>By using ResumeGap, you agree to these terms. The service provides resume analysis, AI-assisted editing, and PDF and Word exports.</p>
      <section>
        <h2>Accounts and acceptable use</h2>
        <p>Use your own Google account and keep your access secure. Submit resumes and job descriptions you have the right to use. Use accurate information and review any changes you make before sending a resume to an employer.</p>
        <p>You may not impersonate others, upload harmful or unlawful material, interfere with the service, or evade scan and welcome-credit limits. We may limit access where necessary to address misuse, fraud, or a security issue.</p>
      </section>
      <section>
        <h2>AI-assisted results</h2>
        <p>ATS scores are ResumeGap estimates of alignment with a supplied job description. Hiring systems and employers use their own criteria. AI-generated suggestions may contain errors or omit context. You are responsible for checking the accuracy of all edits, including experience, credentials, and metrics, before using or submitting them. An analysis or export does not guarantee an interview or job offer.</p>
      </section>
      <section>
        <h2>Credit wallet</h2>
        <p>Credits are digital units for use in ResumeGap. One credit is charged when the full analysis and AI tailoring flow completes. Reopening a saved scan and downloading its PDF or Word file use no additional credits. Welcome credits are subject to eligibility and abuse controls.</p>
        <p>Purchased credits have no scheduled expiry under the current wallet rules and remain in the purchasing account while it is active. Credits are non-transferable and cannot be exchanged for cash. Payment corrections, cancellations, and applicable refund rights are described in our <Link href="/refund-policy">Refund Policy</Link>.</p>
      </section>
      <section>
        <h2>Your information</h2>
        <p>Our <Link href="/privacy-policy">Privacy Policy</Link> explains what we process, how we use it, and how to delete saved scans.</p>
      </section>
    </article>
  );
}
