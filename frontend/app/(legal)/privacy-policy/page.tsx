import type { Metadata } from "next";
import { SupportEmail } from "../support";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How ResumeGap handles Google account details, resumes, job descriptions, and payment records.",
  alternates: { canonical: "/privacy-policy" },
};

export default function PrivacyPolicy() {
  return (
    <article>
      <h1>Privacy Policy</h1>
      <p className="legal-date">Effective December 12, 2026</p>
      <p>ResumeGap processes information to analyze resumes, suggest edits, provide exports, and manage accounts and credits. We do not sell personal data.</p>
      <section>
        <h2>Google sign-in and account data</h2>
        <p>When you sign in with Google, we use your Google account identifier, name, email address, and profile picture when available. We use these details to authenticate you, display your profile, and connect you with your scans and credits. ResumeGap uses Google Sign-In for authentication and does not request access to your Gmail, Drive, or contacts.</p>
      </section>
      <section>
        <h2>Resume and job description processing</h2>
        <p>We extract text from the resume PDF in memory. We send job descriptions and relevant resume text to Google Gemini to analyze requirements, compare evidence, and generate or check tailoring suggestions. Contact details present in the extracted resume may be included. PDF and Word exports are generated from the draft you submit for export.</p>
      </section>
      <section>
        <h2>Storage and deletion</h2>
        <p>Completed signed-in scans store the job description, extracted resume evidence, analysis, and tailoring results. Review decisions and saved Studio drafts remain in your private scan history. To remove a saved scan and its associated draft, use <strong>My Scans</strong> and select <strong>Delete</strong>. Downloaded files stay on your device.</p>
        <p>Your browser stores a short-lived access token and account profile in local storage and uses a 30-day HttpOnly cookie to keep you signed in. Logging out clears the account session from the browser. Guest workspaces use tab session storage. Guest, device, and active scan identifiers use local storage. Use <strong>New Scan</strong> to clear the active guest draft, or clear your browser's site data to remove local copies. Guest results are transient on the service. We retain billing and credit records as needed for reconciliation, fraud prevention, and applicable obligations.</p>
      </section>
      <section>
        <h2>Payments and service providers</h2>
        <p>Razorpay processes checkout and payment details. ResumeGap retains information such as order and payment references, amounts, purchase status, and credits granted. We use IP and browser device information to enforce rate limits and free-credit allowances. Our hosting and database providers process data to operate the service.</p>
      </section>
      <section><h2>Privacy requests</h2><p>For questions about this policy or requests about your personal data, contact <SupportEmail />.</p></section>
    </article>
  );
}
