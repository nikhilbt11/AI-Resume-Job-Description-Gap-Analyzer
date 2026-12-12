import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/carlito/latin-400.css";
import "@fontsource/carlito/latin-700.css";
import "./globals.css";
import { siteUrl } from "../lib/site-url";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: "ResumeGap — AI ATS Resume Checker, Optimizer & Single-Column Resume Generator",
    template: "%s | ResumeGap",
  },
  description: "Check your real enterprise ATS score for free, fix formatting & keyword gaps, and generate clean single-column ATS-friendly PDF & DOCX resumes with zero hallucination.",
  robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
