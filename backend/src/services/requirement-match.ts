const aliases = [
  ["javascript", "js"], ["typescript", "ts"], ["node.js", "nodejs", "node"], ["react", "react.js", "reactjs"],
  ["express", "express.js", "expressjs"], ["next.js", "nextjs"], ["postgresql", "postgres"],
  ["rest api", "restful api", "representational state transfer api"],
  ["ci/cd", "continuous integration and continuous delivery", "continuous integration and delivery", "continuous integration"],
  ["aws", "aws ec2", "amazon web services"], ["gcp", "google cloud platform"], ["api", "application programming interface"],
  ["ui", "user interface"], ["sql", "structured query language"], ["oop", "object-oriented programming"],
  ["microservice architecture", "microservices architecture", "microservice-based architecture"],
  ["system design", "systems design"], ["accessibility testing", "testing for accessibility"],
];

const inflections: Record<string, string> = {
  apis: "api", uis: "ui",
  built: "build", building: "build", wrote: "write", written: "write", writing: "write",
  led: "lead", leading: "lead", made: "make", making: "make", used: "use", using: "use",
  optimized: "optimize", optimizing: "optimize", optimization: "optimize",
  integrated: "integrate", integrating: "integrate", integration: "integrate",
  automated: "automate", automating: "automate", automation: "automate",
  managed: "manage", managing: "manage", management: "manage",
  deployed: "deploy", deploying: "deploy", deployment: "deploy",
};

function stem(word: string) {
  if (Object.hasOwn(inflections, word)) return inflections[word];
  if (!/^[a-z]{4,}$/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (/(?:sses|shes|ches|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s") && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  if (word.length > 5) return word.replace(/(?:ing|ed)$/, "");
  return word;
}

function tokens(text: string) {
  return (text.normalize("NFKC").toLowerCase().match(/\.?[\p{L}\p{N}]+(?:[./][\p{L}\p{N}]+)*(?:\+\+|#)?/gu) ?? [])
    .map(stem);
}

const aliasIndex = new Map<string, string[][]>();
for (const group of aliases) {
  const forms = group.map(tokens);
  for (const form of forms) aliasIndex.set(form.join(" "), forms);
}

export function requirementKey(text: string) {
  const terms = tokens(text);
  return (aliasIndex.get(terms.join(" "))?.[0] ?? terms).join(" ");
}

export function requirementPassages(text: string) {
  return text.split(/\n|(?<=[.!?;])\s+/u)
    .filter((line) => !/\b(?:no\b[^.;]{0,40}\bexperience|not familiar|never used|without experience|lack(?:s|ed|ing)? experience|learning)\b/i.test(line))
    .map((line) => ({ line, words: tokens(line) }));
}

export function equivalentRequirement(passages: ReturnType<typeof requirementPassages>, keyword: string) {
  return requirementMentions(passages, keyword) > 0;
}

export function requirementMentions(passages: ReturnType<typeof requirementPassages>, keyword: string) {
  const terms = tokens(keyword);
  if (!terms.length) return 0;
  const forms = aliasIndex.get(terms.join(" ")) ?? [terms];
  return passages.reduce((total, { words }) => {
    for (let index = 0; index < words.length; index++) {
      const length = Math.max(0, ...forms.filter((form) =>
        form.every((term, offset) => words[index + offset] === term)).map((form) => form.length));
      if (length) { total++; index += length - 1; }
    }
    return total;
  }, 0);
}
