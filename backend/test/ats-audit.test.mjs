import assert from "node:assert/strict";
import { test } from "node:test";
import { computeAtsAudit } from "../dist/services/rag.service.js";

const job = {
  targetRoleTitle: "Full Stack Software Engineer",
  requiredSkills: ["React.js", "Node.js", "GraphQL"],
  preferredSkills: ["AWS"],
  domainKeywords: ["RESTful APIs", "REST API"],
  keyResponsibilities: ["Build and review production software."],
};

function audit(sections, summary = job, similarity = 0.72) {
  return computeAtsAudit({
    chunks: Object.entries(sections).map(([section, content]) => ({ id: section, section, content })),
    responsibilitySimilarities: [similarity],
  }, summary);
}

const pillar = (result, id) => result.pillars.find((item) => item.id === id).score;

test("canonical skill evidence, weighting, and knockout alerts stay deterministic", () => {
  const sections = {
    Skills: "ReactJS, nodejs, AWS(EC2), REST API",
    Experience: "Built REST APIs with React for production services.\nNo GraphQL experience.",
  };
  const result = audit(sections);
  assert.deepEqual(result, audit(sections));
  assert.deepEqual(result.knockoutAlerts, ["GraphQL"]);
  assert.deepEqual(result.matchedKeywords.map(({ keyword }) => keyword), ["React.js", "Node.js", "AWS", "RESTful APIs"]);
  assert.equal(pillar(result, "hardSkills"), 64);
  assert.equal(pillar(result, "experienceProof"), 75);
  assert.equal(pillar(result, "roleFit"), 72);
  assert.equal(result.totalScore, Math.round(result.pillars.reduce((sum, { weight, score }) => sum + weight * score, 0) / 100));
});

test("audit distinguishes one mention, natural repetition, and stuffing", () => {
  const onlyReact = { ...job, requiredSkills: ["React"], preferredSkills: [], domainKeywords: [] };
  assert.equal(pillar(audit({ Skills: "React" }, onlyReact), "hardSkills"), 70);
  assert.equal(pillar(audit({ Skills: "React React" }, onlyReact), "hardSkills"), 100);
  assert.equal(pillar(audit({ Skills: "React ".repeat(7) }, onlyReact), "hardSkills"), 90);
});

test("an unheaded summary keeps the header chunk link and earns contextual credit", () => {
  const onlyReact = { ...job, requiredSkills: ["React"], preferredSkills: [], domainKeywords: [] };
  const result = audit({
    Resume: "Example Applicant\nexample@example.test | +91 9876543210\nFrontend engineer building accessible account dashboards using React.",
    Skills: "React",
  }, onlyReact);
  assert.equal(pillar(result, "experienceProof"), 100);
  assert.equal(result.matchedKeywords[0].matchedSection, "Summary");
  assert.equal(result.matchedKeywords[0].chunkId, "Resume");
});

test("hygiene reports actionable diagnostics and repeated action verbs", () => {
  const result = audit({
    Resume: "Example Applicant | example@example.test | +91 9876543210 | LinkedIn | GitHub",
    Summary: "Full Stack Software Engineer",
    Skills: "React, Node.js",
    Experience: "Software Engineer | Example Company\nJan 2021 – Nov 2023\n" +
      ["dashboards", "reports", "forms", "search"].map((item) => "• Developed " + item + ".").join("\n"),
    Projects: "Portal\n• Built project features to support real-time scheduling needs.",
    Education: "Example University",
  });
  const statuses = Object.fromEntries(result.hygieneChecks.map(({ label, status }) => [label, status]));
  assert.deepEqual(statuses, {
    "Contact Info": "pass", "Date Formats": "pass", "Bullet Length": "warn",
    "Word Count": "warn", "Core Sections": "pass", "Verb Variety": "warn",
  });
  assert.equal(pillar(result, "titleMatch"), 100);
  assert.equal(pillar(result, "hygiene"), 60);
});
