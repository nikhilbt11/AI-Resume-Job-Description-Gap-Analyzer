import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/carlito/latin-400.css";
import "@fontsource/carlito/latin-700.css";
import "./globals.css";
import { siteUrl } from "../lib/site-url";
import { ThemeToggle } from "../components/theme-toggle";

const themeScript = `(() => { try { const saved = localStorage.getItem("resume-gap.theme"); const dark = saved === "dark" || (!saved && matchMedia("(prefers-color-scheme: dark)").matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; document.documentElement.style.colorScheme = dark ? "dark" : "light"; } catch {} })()`;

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
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body><ThemeToggle />{children}</body>
    </html>
  );
}
