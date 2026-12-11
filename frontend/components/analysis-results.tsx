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
  const { baselineScore, matchedKeywords, missingKeywords, chunks } = result;
  const scoreLabel = baselineScore >= 75 ? "Strong alignment" : baselineScore >= 50 ? "Moderate alignment" : "Significant gaps";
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
          <h3 className="text-sm font-bold">Baseline ATS Score</h3>
          <meter className="score-meter" min={0} max={100} value={baselineScore} aria-label="Baseline ATS score" />
          <p className="text-xs font-semibold">{scoreLabel}</p>
        </div>
      </section>

      <section>
        <h3 className="result-heading">Matched Keywords</h3>
        {matchedKeywords.length ? (
          <ul className="flex flex-wrap gap-2">
            {matchedKeywords.map(({ keyword, matchedSection, chunkId, similarity, matchType }) => {
              const evidence = matchedSection + " · " + Math.round(similarity * 100) + "% cosine similarity · " + matchType.toLowerCase() + " match";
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
        <h3 className="result-heading">Missing Keywords</h3>
        <div className="grid gap-3">
          <MissingGroup title="High Priority" keywords={missingKeywords.filter(({ priority }) => priority === "High")} />
          <MissingGroup title="Nice to Have" keywords={missingKeywords.filter(({ priority }) => priority === "Nice to Have")} />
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
