import type { Metadata } from "next";
import { Workspace } from "../components/workspace";
import { faqItems } from "../lib/seo-content";
import { creditPacks } from "../lib/pricing";
import { siteUrl } from "../lib/site-url";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  keywords: [
    "free ATS resume checker", "ATS resume score", "AI resume optimizer", "ATS-friendly resume generator",
    "single-column resume PDF", "resume keyword gap analysis", "resume ATS audit",
  ],
  openGraph: {
    type: "website",
    siteName: "ResumeGap",
    title: "ResumeGap — AI ATS Resume Checker, Optimizer & Single-Column Resume Generator",
    description: "Check your real enterprise ATS score for free, fix formatting & keyword gaps, and generate clean single-column ATS-friendly PDF & DOCX resumes with zero hallucination.",
    url: siteUrl.toString(),
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "ResumeGap AI ATS Resume Checker and Optimizer" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ResumeGap — AI ATS Resume Checker, Optimizer & Single-Column Resume Generator",
    description: "Check your real enterprise ATS score for free, fix formatting & keyword gaps, and generate clean single-column ATS-friendly PDF & DOCX resumes with zero hallucination.",
    images: ["/og-image.png"],
  },
};

export default function Home() {
  const softwareApplication = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "ResumeGap",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    offers: [
      {
        "@type": "Offer",
        name: "Free ATS Audit & Score",
        price: "0",
        priceCurrency: "INR",
        description: "One free ATS readiness scan with no credit card required.",
      },
      ...creditPacks.map((pack) => ({
        "@type": "Offer",
        name: pack.name,
        price: String(pack.amount / 100),
        priceCurrency: pack.currency,
        description: `${pack.credits} credits. One-time payment; credits never expire.`,
      })),
    ],
  };
  const faqPage = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: answer },
    })),
  };
  const jsonLd = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c");

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(softwareApplication) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(faqPage) }} />
      <Workspace />
    </>
  );
}
