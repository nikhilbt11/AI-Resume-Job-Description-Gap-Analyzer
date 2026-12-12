import type { AnalysisResult } from "../lib/analysis";

type MissingKeyword = AnalysisResult["missingKeywords"][number];

function MissingGroup({ title, keywords }: { title: string; keywords: MissingKeyword[] }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold text-[var(--muted)]">{title}</h4>
      {keywords.length ? (
        <ul className="flex flex-wrap gap-2">
          {keywords.map(({ keyword, coverage }) => (
            <li key={keyword} className="keyword-pill" data-kind={coverage === "Weak" ? "weak" : "missing"}>
              {keyword}{coverage === "Weak" && <span className="ml-1.5 opacity-75">· Weak</span>}
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-[var(--muted)]">No gaps found.</p>}
    </div>
  );
}

export function AnalysisResults({ result }: { result: AnalysisResult }) {
  const { baselineScore, baselineAudit, matchedKeywords, missingKeywords, chunks } = result;
  const general = result.mode === "general";
  const scoreLabel = baselineScore >= 75 ? (general ? "Strong readiness" : "Strong alignment")
    : baselineScore >= 50 ? (general ? "Room to improve" : "Moderate alignment") : "Significant gaps";
  const sections = new Map<string, AnalysisResult["chunks"]>();
  for (const chunk of chunks) {
    const group = sections.get(chunk.section) ?? [];
    group.push(chunk);
    sections.set(chunk.section, group);
  }

  return (
    <div className="analysis-results">
      <section className="score-card" data-band={baselineScore >= 75 ? "strong" : baselineScore >= 50 ? "moderate" : "low"}>
        <div className="score-value" aria-hidden="true">
          {baselineScore}<span> / 100</span>
        </div>
        <div className="grow">
          <h3 className="text-sm font-bold">{general ? "Baseline ATS Readiness" : "Baseline ATS Score"}</h3>
          <meter className="score-meter" min={0} max={100} value={baselineScore} aria-label="Baseline ATS score" />
          <p className="text-xs font-semibold">{scoreLabel}</p>
        </div>
      </section>

      {baselineAudit && <>
        <section>
          <h3 className="result-heading">ATS Score Breakdown</h3>
          <ul className="audit-grid">
            {baselineAudit.pillars.map(({ id, label, weight, score, detail }) => (
              <li key={id} className="audit-pillar">
                <div><h4>{label}</h4><span>{weight}% weight</span></div>
                <strong>{score}<small> / 100</small></strong>
                <meter min={0} max={100} value={score} aria-label={label + " score"} />
                <p>{detail}</p>
                {general && id === "impact" && baselineAudit.numericImpactMetrics === 0 && (
                  <p className="impact-tip"><strong>Tip:</strong> Use the Live Studio Editor to add your real metrics
                    (e.g., API latency reduction %, user scale, or modules delivered) to push your ATS score above 90%.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3 className="result-heading">ATS Parser &amp; Formatting Hygiene</h3>
          <ul className="audit-checks">
            {baselineAudit.hygieneChecks.map(({ label, status, detail }) => (
              <li key={label}>
                <div><h4>{label}</h4><p>{detail}</p></div>
                <span data-status={status}>{status === "pass" ? "Pass" : "Warn"}</span>
              </li>
            ))}
          </ul>
        </section>
      </>}

      <section>
        <h3 className="result-heading">{general ? "Supported Role Keywords" : "Matched Keywords"}</h3>
        {matchedKeywords.length ? (
          <ul className="flex flex-wrap gap-2">
            {matchedKeywords.map(({ keyword, matchedSection, chunkId, similarity, matchType }) => {
              const evidence = baselineAudit ? matchedSection + " · " + matchType.toLowerCase() + " keyword evidence"
                : matchedSection + " · " + Math.round(similarity * 100) + "% cosine similarity · " + matchType.toLowerCase() + " match";
              const target = "evidence-" + chunkId;
              return (
                <li key={keyword}>
                  <a
                    className="keyword-pill"
                    data-kind="matched"
                    href={"#" + target}
                    title={evidence}
                    aria-label={keyword + ", " + evidence + ". Show resume evidence."}
                    onClick={() => {
                      const group = document.getElementById(target)?.closest("details");
                      if (group) group.open = true;
                    }}
                  >
                    {keyword}
                  </a>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-xs text-[var(--muted)]">No supported keywords were found.</p>}
      </section>

      <section>
        <h3 className="result-heading">{general ? "Role Benchmark Opportunities" : "Missing Keywords"}</h3>
        <div className="grid gap-3">
          {!general && <MissingGroup title={baselineAudit ? "Missing Must-Have Keywords (Knockout Risks)" : "High Priority"}
            keywords={baselineAudit ? baselineAudit.knockoutAlerts.map((keyword) => ({ keyword, priority: "High", coverage: "Missing" }))
              : missingKeywords.filter(({ priority }) => priority === "High")} />}
          <MissingGroup title={general ? "Use these terms only when your experience supports them" : "Nice-to-Have Keywords"}
            keywords={missingKeywords.filter(({ priority }) => priority === "Nice to Have")} />
        </div>
      </section>

      <section>
        <h3 className="result-heading">Parsed Resume Sections</h3>
        <div className="grid gap-2">
          {[...sections].map(([section, evidence]) => (
            <details className="resume-section" key={section}>
              <summary>
                {section}
                <span>{evidence.length} {evidence.length === 1 ? "chunk" : "chunks"}</span>
              </summary>
              <div className="grid gap-3 px-3 pb-3">
                {evidence.map(({ id, content }) => (
                  <p key={id} id={"evidence-" + id} className="resume-evidence">{content}</p>
                ))}
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
