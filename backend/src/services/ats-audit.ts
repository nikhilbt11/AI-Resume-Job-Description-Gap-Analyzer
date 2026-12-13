import type { AtsAudit, AtsHygieneCheck, AtsPillar, JdSummary, ParsedResume, ResumeChunk } from "../../contracts/tailor.js";
import { contactEmail, githubLabel, linkedinLabel, parsedResumeChunks, resumeActionStart, resumeBulletMarker, resumeEntryHeading, unheadedSummary } from "./parser.service.js";
import { requirementKey, requirementMentions, requirementPassages } from "./requirement-match.js";
import { inferredSectionNotes } from "./resume-hygiene.js";

type AuditJob = JdSummary & { targetRoleTitle: string };
type AuditResume = { chunks?: ResumeChunk[]; parsedResume?: ParsedResume; responsibilitySimilarities: readonly number[] };
const weight = { hardSkills: 35, experienceProof: 15, roleFit: 20, titleMatch: 10, impact: 10, hygiene: 10 };
const month = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";
const standardDate = new RegExp("\\b(?:" + month + ")\\s+(?:19|20)\\d{2}\\s*[-–—]\\s*(?:(?:" + month + ")\\s+(?:19|20)\\d{2}|Present)\\b", "gi");
const anyDate = /\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:[A-Za-z]{3,9}\.?\s+)?(?:(?:19|20)\d{2}|present|current|now)\b/gi;
const scaleSignal = /\b(?:scalable|scale[ds]|production|high[- ]performance|real[- ]time|enterprise|throughput)\b|\b\d+(?:[.,]\d+)?(?:%|\s*(?:ms|seconds?|minutes?|hours?|users?|requests?|transactions?|services?|customers?|teams?|apps?|pages?|tests?|x)\b)/iu;
const strongVerb = /^(?:Achieved|Accelerated|Analyzed|Automated|Built|Collaborated|Consolidated|Configured|Created|Delivered|Deployed|Designed|Developed|Directed|Eliminated|Engineered|Enhanced|Established|Implemented|Improved|Integrated|Introduced|Launched|Led|Maintained|Managed|Migrated|Monitored|Optimized|Orchestrated|Refactored|Reduced|Resolved|Scaled|Shipped|Tested|Validated|Wrote)\b/i;
const normalized = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const context = (section: string) => ["Summary", "Experience", "Work Experience", "Projects"].includes(section);
export const workSection = (section: string) => ["Experience", "Work Experience", "Projects"].includes(section);
const pct = (numerator: number, denominator: number) => denominator ? 100 * numerator / denominator : 0;
const words = (text: string) => text.match(/[\p{L}\p{N}]+(?:[.'/-][\p{L}\p{N}]+)*/gu) ?? [];

function requirements(job: AuditJob) {
  const unique = new Map<string, { keyword: string; required: boolean }>();
  for (const [required, list] of [[true, job.requiredSkills], [false, [...job.preferredSkills, ...job.domainKeywords]]] as const) {
    for (const keyword of list) {
      const key = requirementKey(keyword);
      if (key && !unique.has(key)) unique.set(key, { keyword, required });
    }
  }
  return [...unique.values()];
}

function roleScore(lines: string[], title: string) {
  const roleText = (value: string) => words(value).join(" ").toLowerCase().replace(/\bfull-stack\b/g, "full stack")
    .replace(/\b(?:software|web|full stack) developers?\b/g, (label) => label.replace(/developers?$/, "engineer"));
  const target = roleText(title);
  if (!target) return 0;
  const sources = lines.map(roleText);
  if (sources.some((source) => (" " + source + " ").includes(" " + target + " "))) return 100;
  const core = ["full stack", "software engineer", "frontend", "backend", "mern", "devops", "data engineer", "product manager"]
    .filter((term) => target.includes(term));
  if (target.includes("full stack") && sources.some((source) => /\bmern\b/.test(source))) sources.push("full stack");
  const targetWords = target.split(" ").filter((word) => !/^(?:a|an|the|and|of|for|in)$/.test(word));
  const lexical = Math.max(0, ...sources.map((source) => pct(targetWords.filter((word) => source.split(" ").includes(word)).length, targetWords.length)));
  const matchingCore = core.filter((term) => sources.some((source) => (" " + source + " ").includes(" " + term + " ")));
  return Math.min(90, Math.max(lexical, 0.85 * pct(matchingCore.length, core.length)));
}

function check(label: string, pass: boolean, detail: string): AtsHygieneCheck {
  return { label, status: pass ? "pass" : "warn", detail };
}

export function computeAtsAudit(resume: AuditResume, jd: AuditJob): AtsAudit {
  const chunks = resume.parsedResume ? parsedResumeChunks(resume.parsedResume) : resume.chunks ?? [];
  const inferredSummary = unheadedSummary(chunks);
  const summaryPassages = requirementPassages(inferredSummary?.line ?? "");
  const seen = new Set<string>();
  const evidence = chunks.map((chunk) => {
    const lines = chunk.content.split("\n").filter((line) => {
      const key = chunk.section + "|" + normalized(line);
      if (!line.trim() || (chunk.section === "Resume" && seen.has(key))) return false;
      seen.add(key);
      return true;
    });
    const clean = lines.join("\n").replace(/https?:\/\/\S+|\S+@\S+/g, " ");
    return { ...chunk, lines, passages: requirementPassages(clean) };
  });
  const matchedKeywords: AtsAudit["matchedKeywords"] = [];
  const missingKeywords: AtsAudit["missingKeywords"] = [];
  const knockoutAlerts: string[] = [];
  let hardCredit = 0, hardWeight = 0, proofCredit = 0, matchedRequired = 0, stuffed = 0;
  for (const { keyword, required } of requirements(jd)) {
    const points = required ? 2 : 1;
    hardWeight += points;
    const locations = evidence.map((entry) => ({ entry, count: requirementMentions(entry.passages, keyword) }))
      .filter(({ count }) => count > 0);
    const count = locations.reduce((sum, location) => sum + location.count, 0);
    if (!count) {
      if (required) knockoutAlerts.push(keyword);
      missingKeywords.push({ keyword, priority: required ? "High" : "Nice to Have", coverage: "Missing" });
      continue;
    }
    if (count > 6) stuffed++;
    hardCredit += points * (count === 1 ? 0.7 : count > 6 ? 0.9 : 1);
    const proven = locations.find(({ entry }) => context(entry.section) ||
      (entry.id === inferredSummary?.source.chunkId && requirementMentions(summaryPassages, keyword) > 0));
    const skills = locations.find(({ entry }) => entry.section === "Skills");
    if (required) { matchedRequired++; proofCredit += proven ? 1 : skills ? 0.5 : 0; }
    const { entry } = proven ?? skills ?? locations[0];
    const raw = normalized(keyword).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("(?<![\\p{L}\\p{N}_+#])" + raw + "(?![\\p{L}\\p{N}_+#])", "u");
    const exact = entry.passages.some(({ line }) => pattern.test(normalized(line)));
    const matchedSection = proven && entry.id === inferredSummary?.source.chunkId ? "Summary" : entry.section;
    matchedKeywords.push({ keyword, matchedSection, chunkId: entry.id, similarity: 0, matchType: exact ? "Exact" : "Equivalent" });
  }

  const work = evidence.filter(({ section }) => workSection(section));
  const jobs = work.filter(({ section }) => section !== "Projects").flatMap(({ lines }) => lines);
  const bulletLine = (line: string) => resumeBulletMarker.test(line) || resumeActionStart.test(line) || strongVerb.test(line);
  const bullets = work.flatMap(({ lines }) => lines.filter(bulletLine).map((line) => line.replace(resumeBulletMarker, "").trim()));
  const headers = evidence.filter(({ section }) => section === "Resume" || section === "Summary").flatMap(({ lines }) => lines);
  const profile = headers.join("\n");
  const phone = profile.match(/(?:\+\s*)?(?:\(\d{2,4}\)|\d{2,4})[\d ().-]{5,}\d/g)?.some((value) => {
    const length = value.replace(/\D/g, "").length;
    return length >= 9 && length <= 15;
  });
  const missingContact = [[contactEmail.test(profile), "email"], [phone, "phone"], [linkedinLabel.test(profile), "LinkedIn"], [githubLabel.test(profile), "GitHub"]]
    .filter(([present]) => !present).map(([, label]) => label);
  const dates = jobs.filter((line) => !bulletLine(line)).join("\n");
  const foundDates = [...dates.matchAll(anyDate)].length;
  const standardDates = [...dates.matchAll(standardDate)].length;
  const roleCount = jobs.filter((line, index) => !bulletLine(line) && resumeEntryHeading(line, jobs[index + 1], "Experience")).length;
  const short = bullets.filter((bullet) => words(bullet).length < 8).length;
  const long = bullets.filter((bullet) => words(bullet).length > 38).length;
  const wordCount = evidence.reduce((count, { lines }) => count + words(lines.join(" ")).length, 0);
  const missingSections = ["Summary", "Skills", "Experience", "Projects", "Education"].filter((name) =>
    !(name === "Summary" && inferredSummary) && !evidence.some(({ section, lines }) =>
      lines.length && (section === name || (name === "Experience" && section === "Work Experience"))));
  const inferredNotes = inferredSectionNotes(chunks);
  const openers = new Map<string, number>();
  for (const bullet of bullets) {
    const opener = words(bullet)[0]?.toLowerCase();
    if (opener) openers.set(opener, (openers.get(opener) ?? 0) + 1);
  }
  const repetition = [...openers].filter(([, count]) => count >= 4);
  const hygieneChecks = [
    check("Contact Info", !missingContact.length, missingContact.length ? "Missing " + missingContact.join(", ") + " in the resume header." : "Email, phone, LinkedIn, and GitHub found."),
    check("Date Formats", foundDates > 0 && standardDates === foundDates && standardDates >= roleCount,
      foundDates ? standardDates + " of " + foundDates + " ranges use MMM YYYY – MMM YYYY or Present across " + roleCount + " detected role headings."
        : "Add month and year ranges to Experience entries."),
    check("Bullet Length", bullets.length > 0 && !short && !long, bullets.length ? short + " under 8 words and " + long + " over 38 words across " + bullets.length + " bullets." : "No Experience or Project bullets were detected."),
    check("Word Count", wordCount >= 400 && wordCount <= 850, wordCount + " words detected. Suggested range is 400–850."),
    check("Core Sections", !missingSections.length, (missingSections.length ? "Missing " + missingSections.join(", ") + "." : "All five core sections detected.") +
      (inferredNotes.length ? " " + inferredNotes.join(" ") : "")),
  ];
  const impact = 0.5 * pct(bullets.filter((bullet) => strongVerb.test(bullet)).length, bullets.length) +
    0.2 * (bullets.length ? Math.max(0, 100 - repetition.reduce((sum, [, count]) => sum + (count - 3) * 20, 0)) : 0) +
    0.3 * pct(bullets.filter((bullet) => scaleSignal.test(bullet)).length, bullets.length);
  const hygiene = pct(hygieneChecks.filter(({ status }) => status === "pass").length, hygieneChecks.length);
  hygieneChecks.push(check("Verb Variety", bullets.length > 0 && !repetition.length,
    repetition.length ? repetition.map(([verb, count]) => verb + " (" + count + ")").join(", ") + " repeated as bullet openers."
      : bullets.length ? "No opening verb appears four or more times." : "Add action-led Experience or Project bullets."));
  const semantic = jd.keyResponsibilities.length
    ? pct(resume.responsibilitySimilarities.slice(0, jd.keyResponsibilities.length)
      .reduce((sum, value) => sum + Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)), 0), jd.keyResponsibilities.length)
    : 100;
  const pillar = (id: keyof typeof weight, label: string, score: number, detail: string): AtsPillar =>
    ({ id, label, weight: weight[id], score: Math.round(score), detail });
  const pillars = [
    pillar("hardSkills", "Hard Skills", hardWeight ? pct(hardCredit, hardWeight) : 100,
      matchedKeywords.length + " distinct JD terms supported." + (stuffed ? " " + stuffed + " terms exceed six mentions." : "")),
    pillar("roleFit", "Role Fit", semantic, jd.keyResponsibilities.length
      ? "Semantic evidence for " + jd.keyResponsibilities.length + " responsibilities across Experience and Projects." : "No responsibilities were specified. This pillar receives full credit."),
    pillar("experienceProof", "Experience Proof", jd.requiredSkills.length ? pct(proofCredit, matchedRequired) : 100,
      "Contextual placement for " + matchedRequired + " matched must-have skills."),
    pillar("titleMatch", "Title Match", roleScore([...headers, ...jobs.filter((line) => !bulletLine(line))], jd.targetRoleTitle),
      "Compares the header, summary, and role headings with " + jd.targetRoleTitle + "."),
    pillar("impact", "Impact & Verbs", impact, "Measures strong opening verbs, variety, and documented scope or impact."),
    pillar("hygiene", "ATS Hygiene", hygiene, "Measures contact, dates, bullet length, word count, and core sections."),
  ];
  return {
    totalScore: Math.round(pillars.reduce((total, item) => total + item.score * item.weight, 0) / 100),
    pillars, hygieneChecks, knockoutAlerts, matchedKeywords, missingKeywords,
  };
}
