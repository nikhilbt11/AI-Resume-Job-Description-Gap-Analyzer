import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GoogleAuthProvider } from "../components/google-auth-provider";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/carlito/latin-400.css";
import "@fontsource/carlito/latin-700.css";
import "./globals.css";

const title = "ResumeGap — AI Resume & Job Description ATS Analyzer";
const description = "Compare your resume with a job description, find ATS gaps, review evidence-backed edits, and export your tailored resume as PDF or Word.";

export const metadata: Metadata = {
  title: { default: title, template: "%s | ResumeGap" },
  description,
  openGraph: { type: "website", siteName: "ResumeGap", title, description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><GoogleAuthProvider>{children}</GoogleAuthProvider></body>
    </html>
  );
}
