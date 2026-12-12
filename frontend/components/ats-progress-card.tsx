"use client";

import { useEffect, useRef, useState } from "react";

type ProgressOperation = "analysis" | "tailoring";

const stages = {
  analysis: [
    "Extracting PDF structure, dates & contact links...",
    "Indexing verified skills & detecting target role...",
    "Running 7-layer enterprise ATS parser & scoring rubric...",
  ],
  tailoring: [
    "Cross-checking original resume facts & skill inventory...",
    "Upgrading bullets with strong action verbs & role keywords...",
    "Validating zero-hallucination guardrails & formatting single-column output...",
  ],
} as const;

export function AtsProgressCard({ operation, backendStage }: {
  operation: ProgressOperation;
  backendStage?: string;
}) {
  const card = useRef<HTMLElement>(null);
  const [current, setCurrent] = useState(0);
  const labels = stages[operation];

  useEffect(() => {
    setCurrent(0);
    const timer = window.setInterval(() => {
      setCurrent((value) => Math.min(value + 1, labels.length - 1));
    }, 1_600);
    return () => window.clearInterval(timer);
  }, [labels.length, operation]);

  useEffect(() => {
    if (operation !== "analysis" || !backendStage) return;
    const index = backendStage === "scoring" ? 2 : backendStage === "embedding" ? 1 : 0;
    setCurrent((value) => Math.max(value, index));
  }, [backendStage, operation]);

  useEffect(() => {
    if (window.matchMedia("(max-width: 700px)").matches) {
      card.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  return (
    <section className="ats-progress-card" ref={card} aria-live="polite" aria-label={operation === "analysis" ? "ATS scan progress" : "ATS resume generation progress"}>
      <div className="ats-progress-heading">
        <div>
          <p className="eyebrow">{operation === "analysis" ? "Live ATS scan" : "ATS resume generation"}</p>
          <h3>{operation === "analysis" ? "Scanning your resume" : "Building your ATS-ready resume"}</h3>
        </div>
        <span className="progress-spinner" aria-hidden="true" />
      </div>
      <div className="resume-scanner" aria-hidden="true">
        <div className="resume-scanner-sheet">
          <span className="resume-scanner-title" />
          <span className="resume-scanner-contact" />
          <div className="resume-scanner-lines"><i /><i /><i /><i /><i /><i /><i /><i /></div>
          <span className="resume-scanner-beam" />
        </div>
      </div>
      <ol className="ats-progress-steps">
        {labels.map((label, index) => {
          const state = index < current ? "complete" : index === current ? "active" : "pending";
          return <li key={label} data-state={state} aria-current={state === "active" ? "step" : undefined}>
            <span aria-hidden="true">{state === "complete" ? "✓" : state === "active" ? "" : index + 1}</span>
            <p>{label}</p>
          </li>;
        })}
      </ol>
      <div className="ats-skeletons" aria-hidden="true">
        <div className="ats-skeleton-score"><span /><span /><b /></div>
        <div className="ats-skeleton-lines"><i /><i /><i /><i /></div>
      </div>
    </section>
  );
}
