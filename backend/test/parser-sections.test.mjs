import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkResume } from "../dist/services/parser.service.js";
import { computeAtsAudit } from "../dist/services/rag.service.js";

test("preserves unheaded categorized skills and variant section headings", () => {
  const chunks = chunkResume(`Mira Example
mira@example.com | +91 9876543210 | LinkedIn | GitHub
Full stack engineer building web products.
Frontend: React.js, Next.js, TypeScript
State Management: Redux Toolkit, Zustand
DevOps & Tools: Docker, Git, GitHub Actions
Software Engineer | Acme Corp | Jan 2021 – Present
• Built scalable services.
KEY PROJECTS
1. Hiring Platform
Tech Used: React, Node.js
• Developed workflows.
CERTIFICATE
AWS Certified Developer`);

  assert.deepEqual(chunks.map(({ section }) => section), ["Resume", "Skills", "Experience", "Projects", "Certifications"]);
  assert.match(chunks.find(({ section }) => section === "Skills").content, /Frontend: React\.js/);
  assert.match(chunks.find(({ section }) => section === "Projects").content, /Tech Used: React, Node\.js/);
  assert.equal(chunks.filter(({ inferred }) => inferred).map(({ section }) => section).join(","), "Skills,Experience");
});

test("ATS hygiene explains inferred skills headings", () => {
  const result = computeAtsAudit({
    chunks: [
      { id: "resume", section: "Resume", content: "Mira Example\nmira@example.com | +91 9876543210 | LinkedIn | GitHub" },
      { id: "skills", section: "Skills", inferred: true, content: "Frontend: React.js, Next.js\nState Management: Redux Toolkit, Zustand" },
      { id: "education", section: "Education", content: "Example University" },
    ],
    responsibilitySimilarities: [],
  }, { targetRoleTitle: "Engineer", requiredSkills: [], preferredSkills: [], domainKeywords: [], keyResponsibilities: [] });

  assert.match(result.hygieneChecks.find(({ label }) => label === "Core Sections").detail,
    /Added missing 'SKILLS' section heading so enterprise ATS parsers index your skills properly\./);
});
