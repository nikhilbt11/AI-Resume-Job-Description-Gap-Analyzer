import { comparisonText, keywordPattern } from "./rag.service.js";
import { substantiveChange } from "./resume-hygiene.js";

type WordingGroup = { variants: string[]; preferred?: string; weak?: string[]; terminology?: true };

const wording: WordingGroup[] = [
  { variants: ["API integration", "integration of APIs"], terminology: true },
  { variants: ["continuous integration and continuous delivery", "continuous integration and delivery", "CI/CD"], terminology: true },
  { variants: ["representational state transfer APIs", "RESTful APIs", "REST APIs"], terminology: true },
  { variants: ["representational state transfer API", "RESTful API", "REST API"], terminology: true },
  { variants: ["microservice architecture", "microservices architecture", "microservice-based architecture"], terminology: true },
  { variants: ["full-stack architecture", "full stack architecture", "full-stack application architecture"], terminology: true },
  { variants: ["Amazon Web Services", "AWS"], terminology: true },
  { variants: ["system design", "systems design"], terminology: true },
  { variants: ["Agile development", "Agile software development", "Agile"], terminology: true },
  { variants: ["application programming interfaces", "APIs"], terminology: true },
  { variants: ["application programming interface", "API"], terminology: true },
  { variants: ["structured query language", "SQL"], terminology: true },
  { variants: ["user interfaces", "UIs"], terminology: true },
  { variants: ["user interface", "UI"], terminology: true },
  { variants: ["search engine optimization", "SEO"], terminology: true },
  { variants: ["object-oriented programming", "OOP"], terminology: true },
  { variants: ["accessibility testing", "testing for accessibility"], terminology: true },
  { variants: ["worked on", "contributed to"], preferred: "contributed to", weak: ["worked on"] },
  { variants: ["helped build", "helped develop", "contributed to building", "contributed to developing"], preferred: "contributed to building", weak: ["helped build"] },
  { variants: ["assisted with", "helped with", "supported"], preferred: "supported", weak: ["assisted with", "helped with"] },
  { variants: ["utilized", "leveraged", "used"], preferred: "used", weak: ["utilized", "leveraged"] },
  { variants: ["carried out", "performed"], preferred: "performed", weak: ["carried out"] },
  { variants: ["was responsible for", "held responsibility for"], preferred: "held responsibility for", weak: ["was responsible for"] },
  { variants: ["developed", "built", "created"] },
  { variants: ["collaborated with", "worked with"] },
  { variants: ["maintained", "kept up to date"] },
  { variants: ["monitored", "tracked"], preferred: "monitored", weak: ["tracked"] },
  { variants: ["documented", "wrote documentation for"] },
];

export const wordingExamples = wording.map(({ variants }) => variants.join(" / ")).join("; ");

function phrase(text: string) {
  return new RegExp(keywordPattern(text).source, "giu");
}

function matchWording(text: string, variants: string[]) {
  return variants.map((variant) => text.match(phrase(variant))?.[0]).find(Boolean);
}

function canonical(text: string) {
  let result = text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/\.$/, "");
  result = result.replace(/\b(?:responsive(?:,| and) user-centric|user-centric(?:,| and) responsive)\b/g, "responsive and user-centric");
  // Moving an explicit tool phrase leaves the action and tool attached to the same claim.
  const fronted = /^using ([^,;.!?]+), (.+)$/u.exec(result);
  if (fronted && !/[,;.!?]|\b(?:and|but|while)\b/u.test(fronted[2])) {
    result = fronted[2] + " using " + fronted[1];
  }

  wording.forEach(({ variants, terminology }, index) => {
    const token = "«" + index + "»";
    for (const variant of variants) result = result.replace(phrase(variant), token);
    if (terminology) result = result.replaceAll(token + " (" + token + ")", token);
  });
  return result;
}

function metrics(text: string) {
  return JSON.stringify((text.match(/[+\-−]?\p{N}+(?:[.,:/-]\p{N}+)*(?:\s*[%‰])?/gu) ?? [])
    .map((value) => value.replace(/\s+/g, "")).sort());
}

export function supportedTerm(text: string, keyword: string) {
  const label = comparisonText(keyword);
  if (["react", "react.js", "reactjs"].includes(label) && /\bReact(?:\.js|JS)?\b/u.test(text)) return true;
  if (["node.js", "nodejs"].includes(label) && /\bnode(?:\.js|js)\b/iu.test(text)) return true;
  if (["express", "express.js", "expressjs"].includes(label) && /\bExpress(?:\.js|JS)?\b/u.test(text)) return true;
  if (/^full[- ]stack development$/.test(label) && /\bfull[- ]stack (?:engineer|developer|development)\b/i.test(text)) return true;
  if (["microservice architecture", "microservices architecture", "microservice-based architecture"].includes(label) &&
      keywordPattern("microservices").test(comparisonText(text))) return true;
  const group = wording.find(({ variants, terminology }) =>
    terminology && variants.some((variant) => comparisonText(variant) === label));
  return group ? Boolean(matchWording(text, group.variants)) : keywordPattern(keyword).test(comparisonText(text));
}

export function usesSkill(text: string, keyword: string) {
  const normalized = comparisonText(text);
  const directUse = /\b(?:using|used|utilized|leveraged|built|implemented|configured|automated|integrated|deployed)\s+(?:an?\s+|the\s+)?/gi;
  const usedToBuild = /\b(?:built|implemented|configured|automated|integrated|deployed)\b[^.!?\n]*?\b(?:with|via|in)\s+(?:an?\s+|the\s+)?/gi;
  const group = wording.find(({ variants, terminology }) =>
    terminology && variants.some((variant) => comparisonText(variant) === comparisonText(keyword)));
  const tools = (group?.variants ?? [keyword]).map(keywordPattern);
  return [...normalized.matchAll(directUse), ...normalized.matchAll(usedToBuild)].some((match) =>
    tools.some((tool) => tool.exec(normalized.slice(match.index + match[0].length))?.index === 0));
}

export function isSkillLabel(text: string) {
  return text.length <= 60 &&
    /^(?:\.?[\p{L}\p{N}][\p{L}\p{N}+#&/.-]*)(?: \.?[\p{L}\p{N}][\p{L}\p{N}+#&/.-]*){0,2}$/u.test(text) &&
    !/[./-]$/.test(text) &&
    !/^(?:I|we|built|created|developed|delivered|implemented|improved|leveraged|used|worked|helped|managed|led|designed|deployed|responsible|experienced|knowledge|expertise|familiar)(?:\s|$)/i.test(text);
}

export function preservesSourceFacts(original: string, candidate: string, protectedText: string[] = []) {
  return Boolean(candidate) && metrics(original) === metrics(candidate) &&
    protectedText.every((term) => {
      const pattern = phrase(term);
      return JSON.stringify(original.match(pattern) ?? []) === JSON.stringify(candidate.match(pattern) ?? []);
    });
}

export function retainsFacts(original: string, candidate: string, protectedText: string[] = []) {
  return preservesSourceFacts(original, candidate, protectedText) && canonical(original) === canonical(candidate);
}

function capitalizeLike(match: string, target: string, offset: number) {
  return offset === 0 && /^\p{Lu}/u.test(match) ? target[0].toUpperCase() + target.slice(1) : target;
}

export function tailorWording(
  original: string, proposal: string, jdTerms: string[], protectedText: string[] = [], audited = false,
) {
  const candidate = proposal.trim();
  const modelVerified = audited || retainsFacts(original, candidate, protectedText);
  let rewritten = modelVerified && substantiveChange(original, candidate) ? candidate : original;

  for (const { variants, preferred, weak, terminology } of wording) {
    const target = terminology && jdTerms.find((term) =>
      variants.some((variant) => comparisonText(variant) === comparisonText(term)));
    for (const variant of (target ? variants : weak ?? [])) {
      const replacement = target || preferred;
      if (!replacement || comparisonText(variant) === comparisonText(replacement)) continue;
      // An existing expansion such as "SQL (structured query language)" should not become "SQL (SQL)".
      if (target && phrase(target).test(rewritten)) continue;
      const improved = rewritten.replace(phrase(variant), (match: string, offset: number) => capitalizeLike(match, replacement, offset));
      if (retainsFacts(rewritten, improved, protectedText) && preservesSourceFacts(original, improved, protectedText)) rewritten = improved;
    }
  }

  if (!substantiveChange(original, rewritten)) rewritten = original;
  const addedTerms = jdTerms.filter((keyword) =>
    keywordPattern(keyword).test(comparisonText(rewritten)) && !keywordPattern(keyword).test(comparisonText(original)));
  const substitutions = wording.flatMap(({ variants }) => {
    const before = matchWording(original, variants);
    const after = matchWording(rewritten, variants);
    return before && after && comparisonText(before) !== comparisonText(after) ? ["“" + before + "” → “" + after + "”"] : [];
  });

  let reason = modelVerified ? "The source wording already states the relevant experience clearly."
    : "Kept the original because the model’s proposed change could not be verified against this passage.";
  if (rewritten !== original) {
    const changes = audited && addedTerms.length ? "Integrated terminology supported by the resume while preserving the passage’s claims."
      : substitutions.length ? "Rephrased " + substitutions.join("; ") + "."
      : /^Using\b/i.test(rewritten) && !/^Using\b/i.test(original) ? "Moved the existing tool phrase to the start of the bullet."
      : /(?:responsive, user-centric|user-centric, responsive)/i.test(rewritten) ? "Condensed the original responsive and user-centric descriptors."
      : "Clarified the wording while preserving the original claims.";
    reason = changes + (addedTerms.length ? " Aligned the wording with " + addedTerms.map((keyword) => "“" + keyword + "”").join(", ") + "." : "");
  }

  return { rewritten, reason, keywordsAdded: addedTerms, modelVerified };
}
