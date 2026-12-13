import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkResume } from "../dist/services/parser.service.js";
import { computeAtsAudit } from "../dist/services/rag.service.js";
import { resumeDocumentChunks } from "../dist/services/export.service.js";
import { contactParts } from "../dist/services/resume-layout.js";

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

test("keeps TCS bullets, numbered projects, education rows, and one contact phone", () => {
  const chunks = chunkResume(`Nikhil Bhatt
+91 7310589829 | nikhil@example.com | LinkedIn | GitHub
SUMMARY
Frontend developer building web applications.
Frontend: React.js, Next.js, TypeScript
State Management: Redux Toolkit, Zustand
API Integration: REST APIs, Axios
DevOps & Tools: Docker, Git
AI Tools: OpenAI
Other: Agile
EXPERIENCE
TCS
Jan 2021 – Present
• Built one.
• Built two.
• Built three.
• Built four.
• Built five.
• Built six.
KEY PROJECTS
1. Betting Platform
Tech Used: React, Node.js
• Built betting.
2. Admin Dashboard System
Tech Used: React
• Built dashboard.
3. Real-Time Chat Application
Tech Used: Socket.io
• Built chat.
EDUCATION
BCA (CGPA: 9.15) | 2020 | Shri Guru Ram Rai University
Class XII (CBSE) | 73.8% | 2016
Class X (CBSE) | CGPA: 7.6 | 2014`);
  const experience = chunks.find(({ section }) => section === "Experience").content;
  const projects = chunks.find(({ section }) => section === "Projects").content;
  const education = chunks.find(({ section }) => section === "Education").content.split("\n");
  assert.equal((experience.match(/Built \w+\./g) ?? []).length, 6);
  for (const title of ["1. Betting Platform", "2. Admin Dashboard System", "3. Real-Time Chat Application"]) assert.match(projects, new RegExp(title));
  assert.equal(education.length, 3);

  const contact = contactParts({ phone: "+91 7310589829 | +91 7310589829", email: "nikhil@example.com", location: "Dehradun", links: ["https://github.com/nikhil", "https://github.com/nikhil"] });
  assert.equal(contact.filter(({ text }) => text.includes("7310589829")).length, 1);
  const exported = resumeDocumentChunks({ contactInfo: { name: "Nikhil Bhatt", phone: "+91 7310589829 | +91 7310589829", email: "nikhil@example.com", location: "Dehradun", links: [] }, summary: "Frontend developer", skills: [], experience: [], projects: [], education: education });
  assert.equal((exported.find(({ section }) => section === "Resume").content.match(/7310589829/g) ?? []).length, 1);
  assert.equal(exported.find(({ section }) => section === "Education").content.split("\n").length, 3);
});

test("moves structured Project entries out of Experience without losing contribution bullets", () => {
  const chunks = chunkResume(`EXPERIENCE
Software Engineer
Role: Software Engineer - Frontend Developer
Company: Quantum Horizon Technology
Duration: Mar 2024 Jun 2026
Key Contributions:
• Built the frontend dashboard.
Project: Betting Platform (Professional Project)
Role: Software Engineer
Company: Quantum Horizon Technology
Duration: Mar 2024 Jun 2026
Key Contributions:
• Built betting workflows.
• Added payment integrations.
Project: Admin Dashboard System (Professional Project)
Role: Software Engineer
Company: Quantum Horizon Technology
Duration: Jun 2022 Feb 2024
Key Contributions:
• Built administrative controls.
• Improved reporting workflows.`);

  assert.deepEqual(chunks.map(({ section }) => section), ["Experience", "Projects"]);
  const projects = chunks.find(({ section }) => section === "Projects").content;
  assert.match(projects, /Project: Betting Platform/);
  assert.match(projects, /Built betting workflows/);
  assert.match(projects, /Added payment integrations/);
  assert.match(projects, /Project: Admin Dashboard System/);
  assert.match(projects, /Built administrative controls/);
  assert.match(projects, /Improved reporting workflows/);
  assert.match(chunks.find(({ section }) => section === "Experience").content, /Role: Software Engineer - Frontend Developer/);
});
