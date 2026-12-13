import type { AtsAudit, AtsPillar, JdSummary, ParsedResume, ResumeChunk } from "../../contracts/tailor.js";
import { parsedResumeChunks } from "./parser.service.js";
import { workSection } from "./ats-audit.js";
import { contactEmail, resumeActionStart, resumeBulletMarker, resumeEntryHeading, unheadedSummary } from "./parser.service.js";
import { cleanResumeLine, datedSection, inferredSectionNotes, normalizeRoleDates, originalSkillGroups, roleDateRange, urlParts } from "./resume-hygiene.js";
import { requirementMentions, requirementPassages } from "./requirement-match.js";

const profiles = [
  { title: "Full Stack MERN Developer", pattern: /\bmern\b/i, terms: ["React", "Node.js", "Express", "MongoDB", "JavaScript", "REST APIs", "Git", "Testing"] },
  { title: "Full Stack Developer", pattern: /\bfull[- ]stack\b/i, terms: ["Frontend Development", "Backend Development", "JavaScript", "REST APIs", "SQL", "Git", "Testing", "Deployment"] },
  { title: "Frontend Developer", pattern: /\bfront[- ]?end\b/i, terms: ["JavaScript", "TypeScript", "HTML", "CSS", "Responsive Design", "Accessibility", "Testing", "Git"] },
  { title: "Backend Developer", pattern: /\bback[- ]?end\b/i, terms: ["REST APIs", "SQL", "Authentication", "Testing", "Caching", "Microservices", "Git", "Deployment"] },
  { title: "DevOps Engineer", pattern: /\b(?:devops|site reliability)\b/i, terms: ["CI/CD", "Docker", "Kubernetes", "Monitoring", "Infrastructure as Code", "Linux", "Automation"] },
  { title: "Data Engineer", pattern: /\bdata engineer\b/i, terms: ["SQL", "Python", "ETL", "Data Pipelines", "Data Modeling", "Data Quality", "Data Warehousing"] },
  { title: "Data Analyst", pattern: /\bdata analys[ti]/i, terms: ["SQL", "Excel", "Reporting", "Dashboards", "Data Visualization", "Statistics", "Data Cleaning"] },
  { title: "Product Manager", pattern: /\bproduct manage[rm]/i, terms: ["Product Roadmap", "Product Strategy", "Stakeholder Management", "User Research", "Analytics", "Prioritization"] },
  { title: "Software Engineer", pattern: /\b(?:software|application|web) (?:engineer|developer)\b/i, terms: ["Software Development", "Testing", "Git", "Debugging", "Code Review", "Documentation", "Deployment"] },
] as const;

export function generalBenchmark(input: ResumeChunk[] | ParsedResume) {
  const chunks = Array.isArray(input) ? input : parsedResumeChunks(input);
  const intro = [...chunks.filter(({ section }) => section === "Summary").map(({ content }) => content), unheadedSummary(chunks)?.line ?? ""].join(" ");
  const headers = chunks.filter(({ section }) => section === "Resume").flatMap(({ content }) => content.split("\n").slice(0, 5));
  const roles = chunks.filter(({ section }) => section.endsWith("Experience")).flatMap(({ section, content }) =>
    content.split("\n").filter((line) => resumeEntryHeading(line, "", section)));
  const skills = chunks.filter(({ section }) => section === "Skills").map(({ content }) => content).join(" ");
  const explicit = [intro, ...headers, ...roles].map((line) =>
    profiles.find(({ pattern }) => pattern.test(line))).find(Boolean);
  const inferred = /\breact\b/i.test(skills) && /\bnode(?:\.js)?\b/i.test(skills) && /\bmongodb\b/i.test(skills) ? profiles[0] : undefined;
  const profile = explicit ?? inferred;
  const roleTitle = profile?.title ?? roles[0]?.split(/\s+[-–—|]\s+/)[0]?.replace(roleDateRange, "").trim().slice(0, 120) ?? "General Professional";
  const jdSummary: JdSummary = { requiredSkills: [], preferredSkills: [], keyResponsibilities: [], domainKeywords: [...(profile?.terms ?? [])] };
  return { roleTitle: roleTitle || "General Professional", jdSummary };
}

export const strongActionVerb = /^(?:Accelerated|Achieved|Analyzed|Automated|Built|Collaborated|Configured|Consolidated|Created|Delivered|Deployed|Designed|Developed|Diagnosed|Documented|Engineered|Enhanced|Established|Implemented|Improved|Integrated|Introduced|Launched|Led|Maintained|Managed|Migrated|Monitored|Optimized|Refactored|Reduced|Resolved|Scaled|Secured|Shipped|Standardized|Streamlined|Tested|Validated|Wrote)\b/i;
const quantitative = /\b\d[\d,.]*\s*\+?\s*(?:%|×|x\b|ms\b|years?\b|months?\b|seconds?\b|minutes?\b|hours?\b|users?\b|customers?\b|requests?\b|services?\b|features?\b|modules?\b|endpoints?\b|tests?\b|transactions?\b|records?\b|teams?\b|releases?\b)|(?:[$₹€£])\s*\d/iu;
const scope = /\b(?:enterprise|real[- ]time|high[- ]volume|large[- ]scale|production(?:[- ]ready)?|throughput|concurren\w*|scalab\w*|distributed|high[- ]performance|end[- ]to[- ]end|cross[- ]functional|across (?:devices|teams|services|environments)|(?:front[- ]?end.{0,24}back[- ]?end|front[- ]?end.{0,24}QA))\b/i;
const architecturalImpact = /\b(?:reus(?:able|ability)|architectur\w*|performan\w*|reliab\w*|maintainab\w*|monitor\w*|debug\w*|responsive|accessib\w*|consisten\w*|security|secure|automati\w*|scalab\w*|error[- ]handling|efficien\w*|workflows?|track\w*|support|bug fixes|integration|deploy\w*|data handling|user experience|delivery|release|test(?:ed|ing|s)?)\b/i;
const artifact = /\b(?:APIs?|(?:web )?apps?|applications?|architecture|components?|dashboards?|endpoints?|features?|front[- ]?end|back[- ]?end|interfaces?|integrations?|layouts?|modules?|pipelines?|platforms?|portals?|services?|systems?|tests?|tool(?:s|ing)?|users?|views?|workflows?|code reviews?|bug fixes|releases?|reports?|documentation|data)\b/i;
const connection = /\b(?:to|so that|enabling|resulting in|which|thereby|while)\s+(?:automate|build|convert|create|deliver|detect|diagnose|enable|ensure|identify|improve|increase|integrate|maintain|manage|monitor|optimize|protect|reduce|resolve|scale|simplify|standardize|streamline|support|test|track|validate|[a-z]+ing)\b/i;
const followThrough = /(?:\band\s+|,\s*)(?:automated|delivered|enabled|ensured|improved|monitored|optimized|reduced|resolved|scaled|secured|simplified|streamlined|validated)\b/i;
const contextPhrase = /\b(?:for|across|during|throughout|before)\s+(?:[\p{L}#.+-]+\s+){0,5}[\p{L}#.+-]+/iu;
const proportion = (part: number, total: number) => total ? part / total : 0;

export function engineeringEvidence(bullet: string, hasSkill: boolean) {
  const concrete = hasSkill || artifact.test(bullet);
  const scoped = scope.test(bullet);
  const impact = architecturalImpact.test(bullet);
  const explicit = connection.test(bullet) || followThrough.test(bullet);
  const purpose = explicit || ((scoped || impact) && contextPhrase.test(bullet));
  const measured = quantitative.test(bullet);
  const structured = strongActionVerb.test(bullet) && concrete && purpose;
  // Each dimension is capped once per bullet. Repetition of a phrase cannot increase credit.
  const credit = Number(concrete) * .22 + Number(scoped || impact) * .26 +
    (explicit ? .25 : purpose ? .04 : 0) + Number(structured && explicit) * .12 + Number(measured) * .15;
  return { structured, measured, scoped: scoped || impact, credit };
}

export function computeGeneralAudit(input: ResumeChunk[] | ParsedResume, benchmark: JdSummary & { targetRoleTitle?: string }): AtsAudit {
  const chunks = Array.isArray(input) ? input : parsedResumeChunks(input);
  const lines = [...new Set(chunks.filter(({ section }) => workSection(section)).flatMap(({ content }) => content.split("\n")))];
  const skills = originalSkillGroups(chunks);
  const distinctSkills = [...new Set(skills.flatMap(({ items }) => items.map((skill) => skill.toLowerCase())))];
  const candidateTerms = [...new Set([...distinctSkills, ...benchmark.domainKeywords])];
  const bullets = lines.filter((line) => resumeBulletMarker.test(line) || resumeActionStart.test(line) || strongActionVerb.test(line))
    .map((line) => {
      const text = line.replace(resumeBulletMarker, "").trim();
      const passages = requirementPassages(text);
      const hasSkill = candidateTerms.some((skill) => requirementMentions(passages, skill) > 0);
      return { text, hasSkill, ...engineeringEvidence(text, hasSkill) };
    });
  const verbs = bullets.flatMap(({ text }) => text.match(strongActionVerb)?.[0].toLowerCase() ?? []);
  const varietyTarget = Math.min(12, Math.ceil(bullets.length * .65));
  const variety = Math.min(1, proportion(new Set(verbs).size, varietyTarget));
  const quantified = bullets.filter(({ measured }) => measured).length;
  const scopeCount = bullets.filter(({ scoped }) => scoped).length;
  const skilledBullets = bullets.filter(({ hasSkill }) => hasSkill).length;
  const evidence = chunks.map((chunk) => ({
    ...chunk, passages: requirementPassages(urlParts(chunk.content).filter(({ url }) => !url).map(({ text }) => text).join(" ")),
  }));
  const matchedKeywords: AtsAudit["matchedKeywords"] = [];
  const missingKeywords: AtsAudit["missingKeywords"] = [];
  let contextual = 0;
  for (const keyword of benchmark.domainKeywords) {
    const supported = evidence.filter(({ passages }) => requirementMentions(passages, keyword) > 0);
    const work = supported.find(({ section }) => workSection(section));
    const context = supported.find(({ section }) => section === "Summary");
    const match = work ?? context ?? supported[0];
    if (work) contextual++;
    if (match) matchedKeywords.push({ keyword, matchedSection: match.section, chunkId: match.id, similarity: 0, matchType: "Equivalent" });
    else missingKeywords.push({ keyword, priority: "Nice to Have", coverage: "Missing" });
  }
  const headers = chunks.filter(({ section }) => section === "Resume" || section === "Summary").map(({ content }) => content).join("\n");
  const dates = chunks.filter(({ section }) => datedSection(section))
    .flatMap(({ content }) => content.split("\n").filter((line) => !resumeBulletMarker.test(line) && roleDateRange.test(line)));
  const tenure = /\b\d+(?:\.\d+)?\+?\s+years?\s+(?:of\s+)?(?:[\p{L}-]+\s+){0,3}experience\b/iu.test(headers);
  const impactScore = Math.min(100, Math.round(100 * proportion(bullets.reduce((sum, item) => sum + item.credit, 0), bullets.length) +
    (bullets.length && tenure ? 3 : 0)));
  const checks: [string, boolean, string][] = [
    ["Contact header", contactEmail.test(headers), "Provide a selectable email in the contact header."],
    ["Recognizable sections", Boolean(skills.length && lines.length), "Use standard Skills and Experience or Projects headings." +
      (inferredSectionNotes(chunks).length ? " " + inferredSectionNotes(chunks).join(" ") : "")],
    ["Standardized dates", dates.length > 0 && dates.every((line) => normalizeRoleDates(line) === line),
      dates.length ? dates.length + " date ranges checked. Months are abbreviated where provided." : "Add date ranges to Experience or Education entries."],
    ["Clean text", chunks.every(({ content }) => content.split("\n").filter(Boolean).every((line) => cleanResumeLine(line) === line.trim())), "Remove PDF footer text, badges, and stray template fragments."],
    ["Summary", chunks.some(({ section, content }) => section === "Summary" && content.trim().length >= 40) || Boolean(unheadedSummary(chunks)), "Use a clear professional summary near the top."],
  ];
  const hygieneChecks = checks.map(([label, pass, detail]) => ({ label, status: pass ? "pass" as const : "warn" as const, detail }));
  const pillars: AtsPillar[] = [
    { id: "actionVerbs", label: "Action Verb Strength & Variety", weight: 25,
      score: Math.min(100, Math.round(75 * proportion(verbs.length, bullets.length) + 25 * variety)),
      detail: verbs.length + " of " + bullets.length + " bullets lead with a strong action verb, with " + new Set(verbs).size + " different verbs." },
    { id: "impact", label: "Quantifiable Impact & Scale Signals", weight: 25,
      score: impactScore,
      detail: quantified + " bullets have explicit measurements and " + scopeCount + " show engineering scope or architectural impact." +
        (tenure ? " Documented years of experience contribute to the scope score." : "") },
    { id: "skillsOrganization", label: "Skills Completeness & Organization", weight: 20,
      score: skills.length ? Math.round(45 + Math.min(1, distinctSkills.length / 8) * 30 + (skills.some(({ category }) => category !== "Skills") ? 25 : 0)) : 0,
      detail: distinctSkills.length + " distinct skills are listed across " + skills.length + " groups." },
    { id: "roleDensity", label: "Role Keyword Density", weight: 15,
      score: Math.round(benchmark.domainKeywords.length
        ? 70 * proportion(matchedKeywords.length * .6 + contextual * .4, benchmark.domainKeywords.length) + 30 * proportion(skilledBullets, bullets.length)
        : 100 * proportion(skilledBullets, bullets.length)),
      detail: (benchmark.domainKeywords.length ? contextual + " benchmark terms are evidenced in Experience or Projects. " : "") +
        skilledBullets + " of " + bullets.length + " work bullets show a skill in context." },
    { id: "hygiene", label: "Parser & Formatting Hygiene", weight: 15,
      score: Math.round(100 * proportion(checks.filter(([, pass]) => pass).length, checks.length)), detail: "Checks contact, structure, dates, text cleanup, and summary." },
  ];
  return { totalScore: Math.round(pillars.reduce((sum, { score, weight }) => sum + score * weight / 100, 0)),
    targetRoleTitle: benchmark.targetRoleTitle,
    pillars, hygieneChecks, matchedKeywords, missingKeywords, knockoutAlerts: [], numericImpactMetrics: quantified };
}
