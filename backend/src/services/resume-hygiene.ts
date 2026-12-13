import type { ResumeChunk } from "../../contracts/tailor.js";

export const durationBadge = /^\d+\s*(?:days?|months?)$/i;
const fragment = /\s*\|\s*(?:%|grade(?:\s*:)?)\s*(?=\||$)/gi;
const contactEmail = /[\w.+-]+@[\w.-]+\.[\p{L}]{2,}/iu;

export function cleanResumeLine(value: string) {
  const line = normalizeResumeArtifacts(value.trim()
    .replace(/(\+?\d[\d ().-]{7,}\d)\s*@\s*(?=[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)/gi, "$1 | ")
    .replace(fragment, "").trim());
  return durationBadge.test(line) || /^(?:page\s+\d+\s*(?:(?:of|\/)\s*\d+)?\s*$|--\s*\d+\s+of\s+\d+\s*--$|powered by\b)/i.test(line)
    ? "" : line;
}

const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const month = "(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?[ \\t]+|(?:0?[1-9]|1[0-2])[/-])";
const year = "(?:19|20)\\d{2}";
const present = "present|current|ongoing|now";
const date = "(?:" + month + ")?" + year;
const dated = month + year;
const separator = "[ \\t]*(?:[-‐‑–—−]|to)[ \\t]*";
const implicitEnd = "(?=[ \\t]+(?:" + dated + "|" + present + ")\\b)[ \\t]+";
export const roleDateRange = new RegExp("\\b(" + date + ")(?:" + separator + "|" + implicitEnd + ")(" + date + "|" + present + ")\\b", "i");
export const datedSection = (section: string) => section.endsWith("Experience") || section === "Education";

export function substantiveChange(original: string, edited: string) {
  const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return normalize(original) !== normalize(edited);
}

export function mergeRoleTitles(primary: string, secondary: string) {
  const first = primary.trim();
  const second = secondary.trim();
  if (!first) return second;
  if (!second || first.toLowerCase() === second.toLowerCase()) return first;
  const normalizedFirst = first.toLowerCase().replace(/\s+/g, " ");
  const normalizedSecond = second.toLowerCase().replace(/\s+/g, " ");
  if (normalizedSecond.startsWith(normalizedFirst + " - ") || normalizedSecond.startsWith(normalizedFirst + " – ")) return second;
  if (normalizedFirst.startsWith(normalizedSecond + " - ") || normalizedFirst.startsWith(normalizedSecond + " – ")) return first;
  return first + " - " + second;
}

function legacyNormalizeRoleDates(value: string) {
  // Normalize separators removed by PDF text extraction before applying the date formatter.
  function format(part: string) {
    const year = part.match(/\d{4}$/)?.[0];
    if (!year) return "Present";
    const prefix = part.slice(0, -4).trim();
    if (!prefix) return year;
    const month = /^\d/.test(prefix) ? months[parseInt(prefix, 10) - 1] : months.find((m) => m.toLowerCase() === prefix.slice(0, 3).toLowerCase());
    return month ? month + " " + year : year;
  }
  return value.replace(new RegExp(roleDateRange.source, "gi"), (_match, start: string, end: string) => format(start) + " – " + format(end));
}

export function normalizeRoleDates(value: string) {
  const mojibakeDash = String.fromCodePoint(0xE2, 0x20AC, 0x201C);
  const normalized = legacyNormalizeRoleDates(value).replaceAll(mojibakeDash, "\u2013");
  const month = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const implicit = new RegExp("\\b((?:" + month + "\\.?\\s+)?\\d{4})\\s+((?:" + month + "\\.?\\s+)?\\d{4}|present|current|ongoing|now)\\b", "giu");
  return normalized.replace(implicit, (_match, start: string, end: string) => {
    const startYear = start.match(/\d{4}$/)?.[0] ?? start;
    const endYear = end.match(/\d{4}$/)?.[0] ?? end;
    return start.replace(startYear, startYear) + " \u2013 " + end.replace(endYear, endYear);
  });
}

export function normalizeResumeArtifacts(value: string) {
  return normalizeRoleDates(value)
    .replace(/(?<=[\p{L}\p{N}])-\s+(?=[\p{Ll}\p{N}])/gu, "-")
    .replace(/\bYoutube\b/gi, "YouTube")
    .replace(/\bGithub\b/gi, "GitHub")
    .replace(/\bLinkedin\b/gi, "LinkedIn")
    .replace(/\bAl(?=\s*(?:-\s*)?(?:powered|driven|based|model|models|automation|assistant|assistants|workflow|workflows)\b|\s*\/\s*ML\b)/gi, "AI");
}

export type ContactPart = { text: string; url?: string };
const urlPattern = /(?:https?:\/\/|www\.|(?:linkedin|github)\.com\/)[^\s|<>"“”]+/gi;

export function urlParts(value: string): ContactPart[] {
  const parts: ContactPart[] = [];
  let offset = 0;
  for (const match of value.matchAll(urlPattern)) {
    const index = match.index;
    if (index > 0 && /[@\w.]/.test(value[index - 1])) continue;
    let text = match[0].replace(/[.,;:!?]+$/, "");
    while (text.endsWith(")") && text.split(")").length > text.split("(").length) text = text.slice(0, -1);
    const parsed = URL.parse(/^https?:\/\//i.test(text) ? text : "https://" + text);
    if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password || !parsed.hostname.includes(".")) continue;
    if (index > offset) parts.push({ text: value.slice(offset, index) });
    parts.push({ text, url: parsed.href });
    offset = index + text.length;
  }
  if (offset < value.length) parts.push({ text: value.slice(offset) });
  return parts;
}

export const resumeUrls = (text: string) => urlParts(text).filter((part) => part.url);

export function contactValueKey(value: string) {
  const text = value.trim();
  if (!text) return "";
  if (contactEmail.test(text)) return "email:" + text.match(contactEmail)?.[0].toLowerCase();
  const digits = text.replace(/\D/g, "");
  if (digits.length >= 9 && digits.length <= 15 && /^[+\d ().-]+$/.test(text)) return "phone:" + digits;
  const url = resumeUrls(text)[0]?.url;
  return url ? "url:" + url.replace(/^(?:https?:\/\/)(?:www\.)?/i, "").replace(/\/$/, "").toLowerCase() : "text:" + text.replace(/\s+/g, " ").toLowerCase();
}

export function distinctUrls(text: string) {
  const seen = new Set<string>();
  return resumeUrls(text).flatMap(({ text, url }) => {
    const key = url?.replace(/^(?:https?:\/\/)(?:www\.)?/i, "").replace(/\/$/, "");
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [text];
  });
}

export function originalSkillGroups(chunks: ResumeChunk[]) {
  const categories = new Map<string, string[]>();
  let category = "Skills";
  for (const chunk of chunks.filter(({ section }) => section === "Skills")) {
    for (const line of chunk.content.split("\n")) {
      const clean = cleanResumeLine(line).replace(/^(?:[•●▪◦‣]\s*|[-*]\s+)/u, "");
      if (!clean) continue;
      const label = clean.match(/^([^:]{1,55}):\s*(.*)$/);
      if (label && !/[,;|]|https?/i.test(label[1])) category = label[1].trim();
      const skills = (label && category === label[1].trim() ? label[2] : clean)
        .split(/\s*(?:[,;|•●▪]|\s\/\s)\s*(?![^()]*\))/u).map((skill) => skill.trim()).filter(Boolean);
      if (!skills.length) continue;
      const items = categories.get(category) ?? [];
      categories.set(category, [...items, ...skills]);
    }
  }
  return [...categories].map(([category, items]) => ({ category, items }));
}

export function inferredSectionNotes(chunks: ResumeChunk[]) {
  const sections = [...new Set(chunks.filter(({ inferred }) => inferred).map(({ section }) => section))];
  return sections.map((section) => {
    const heading = section.toUpperCase();
    const reason = section === "Skills"
      ? "so enterprise ATS parsers index your skills properly."
      : "so enterprise ATS parsers index this content properly.";
    return "Added missing '" + heading + "' section heading " + reason;
  });
}

export function organizeFlatSkills(groups: ReturnType<typeof originalSkillGroups>) {
  if (groups.length !== 1 || !/^skills$/i.test(groups[0].category)) return groups;
  const labels = [
    ["Languages", /^(?:JavaScript|TypeScript|Python|Java|Kotlin|Go|Rust|C\+\+|C#|Ruby|PHP|SQL|Swift|Scala)$/i],
    ["Frontend", /^(?:React(?:\.js)?|React Native|Next\.js|Angular|Vue(?:\.js)?|Svelte(?:Kit)?|HTML5?|CSS3?|Tailwind CSS|Material UI|Redux(?: Toolkit)?|Zustand)$/i],
    ["Backend & APIs", /^(?:Node\.js|Express(?:\.js)?|NestJS|GraphQL|REST(?:ful)? APIs?|Socket\.io|Django|Flask|FastAPI|Spring(?: Boot)?)$/i],
    ["Databases & Caching", /^(?:MongoDB|Redis|PostgreSQL|MySQL|SQLite|DynamoDB|Firebase|Elasticsearch)$/i],
    ["Cloud & Delivery", /^(?:AWS(?:\s*\([^)]*\))?|Azure|GCP|Docker|Kubernetes|CI\/CD|Terraform|Jenkins|GitHub Actions)$/i],
    ["Version Control", /^(?:Git|Subversion|SVN|Mercurial)$/i],
  ] as const;
  const sorted = new Map<string, string[]>();
  for (const item of groups[0].items) {
    const category = labels.find(([, pattern]) => pattern.test(item))?.[0] ?? "Additional Skills";
    const items = sorted.get(category) ?? [];
    items.push(item);
    sorted.set(category, items);
  }
  return sorted.size > 1 ? [...sorted].map(([category, items]) => ({ category, items })) : groups;
}
