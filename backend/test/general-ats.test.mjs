import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { PDFParse } from "pdf-parse";
import PDFDocument from "pdfkit";
import { createApp } from "../dist/app.js";
import { chunkResume, resumeActionStart } from "../dist/services/parser.service.js";
import { computeGeneralAudit, generalBenchmark } from "../dist/services/general-ats.js";
import { normalizeResumeArtifacts, normalizeRoleDates, organizeFlatSkills, originalSkillGroups, substantiveChange } from "../dist/services/resume-hygiene.js";
import { tailorWording } from "../dist/services/tailor-wording.js";

const skills = ["JavaScript", "TypeScript", "React", "Redux", "Next.js", "HTML", "CSS", "Tailwind CSS", "Node.js",
  "Express", "MongoDB", "PostgreSQL", "REST APIs", "Git", "Docker", "CI/CD", "Testing"];
const social = ["https://linkedin.com/in/resume-fixture", "https://github.com/resume-fixture"];
const projectUrl = "https://example.org/projects/opryxa";
const source = [
  "Casey Sample", "+91-7000000000@casey@example.test | Bengaluru | linkedin.com/in/resume-fixture | github.com/resume-fixture", "",
  "Summary", "Full Stack MERN Developer who worked on web apps using React and Node.js.",
  "Skills", "Frontend: " + skills.slice(0, 8).join(", "), "Backend and tools: " + skills.slice(8).join(", "),
  "Experience", "Full Stack Developer - Sample Works", "January 2021 November 2023",
  "• Carried out testing of REST APIs before release.", "• Worked with designers to build browser layouts.",
  "• Maintained a production portal that served 400 users.", "822 Days",
  "Projects", "OPRYXA - OPRYXA 1 Months 1 Months", "Demo", "Tech Stack: React, Express",
  "• Developed OPRYXA, a lead-generation tool using React.", "• Tracked rendering times with browser tooling.",
  "Page 1 of 2", "Powered by Fixture Builder", "Education", "Example University | Grade | %", "September 2016", "June 2020",
];

function fixturePdf() {
  const doc = new PDFDocument();
  const buffers = [];
  doc.on("data", (bytes) => buffers.push(bytes));
  const finished = once(doc, "end").then(() => Buffer.concat(buffers));
  for (const line of source) doc.fontSize(9).text(line, line === "Demo" ? { link: projectUrl } : {});
  doc.end();
  return finished;
}

test("hygiene parses each source skill and standardizes dates without inventing precision", () => {
  const chunks = chunkResume(source.join("\n"));
  assert.deepEqual(originalSkillGroups(chunks).flatMap(({ items }) => items), skills);
  assert.deepEqual(originalSkillGroups(chunkResume("SKILLS\nRedis\tTailwind CSS\tMaterial UI\nRedux Toolkit")).flatMap(({ items }) => items),
    ["Redis", "Tailwind CSS", "Material UI", "Redux Toolkit"]);
  assert.match(chunks[0].content, /7000000000 \| casey@example\.test/);
  assert.doesNotMatch(chunks.map(({ content }) => content).join("\n"), /822 Days|Powered by|Page 1 of 2|\| Grade|\| %/);
  assert.equal(normalizeRoleDates("January 2021 - November 2023"), "Jan 2021 – Nov 2023");
  assert.equal(normalizeRoleDates("01/2024 to current"), "Jan 2024 – Present");
  assert.equal(normalizeRoleDates("2021 - 2023"), "2021 – 2023");
  assert.equal(normalizeRoleDates("Mar 2024 Jun 2026"), "Mar 2024 – Jun 2026");
  assert.equal(normalizeResumeArtifacts("production- ready Youtube Github Linkedin Al-powered; Al joined the team."),
    "production-ready YouTube GitHub LinkedIn AI-powered; Al joined the team.");
  assert.equal(normalizeResumeArtifacts("Mar 2024 - Jun 2026; Jan 2021 – Nov 2023"),
    "Mar 2024 – Jun 2026; Jan 2021 – Nov 2023");
  for (const verb of ["Architected", "Engineered", "Spearheaded", "Streamlined"]) {
    assert.ok(resumeActionStart.test(verb + " reliable services."));
  }
  const normalizedResume = chunkResume("Experience\nEngineer - Example\nMar 2024 - Jun 2026\n• Architected Al-powered services with Github and Linkedin.");
  const normalizedText = normalizedResume.map(({ content }) => content).join("\n");
  assert.match(normalizedText, /Mar 2024 – Jun 2026/);
  assert.match(normalizedText, /Architected AI-powered services with GitHub and LinkedIn/);
  assert.match(chunks.find(({ section }) => section === "Education").content, /Sep 2016 – Jun 2020/);
  const categorized = organizeFlatSkills([{ category: "Skills", items: skills }]);
  assert.ok(categorized.length > 1);
  assert.deepEqual(categorized.flatMap(({ items }) => items).sort(), [...skills].sort());
});

test("readiness credits engineering evidence and excludes cosmetic edits and unsupported numeric inflation", () => {
  const raw = "Summary\nFrontend Developer with 4 years of experience.\nExperience\nEngineer | Sample Works\nJan 2021 Nov 2023\n" +
    "• Built large-scale React dashboard components for real-time monitoring.\n• Designed reusable frontend architecture for cross-functional systems.";
  const improved = raw.replace("Built large-scale React dashboard components for real-time monitoring.",
    "Built large-scale dashboard components with React to monitor operations in real time.").replace(
    "Designed reusable frontend architecture for cross-functional systems.",
    "Designed reusable frontend architecture to support cross-functional systems.");
  const before = chunkResume(raw);
  const job = generalBenchmark(before).jdSummary;
  const baseline = computeGeneralAudit(before, job);
  const projected = computeGeneralAudit(chunkResume(improved), job);
  const impact = (audit) => audit.pillars.find(({ id }) => id === "impact").score;
  assert.ok(impact(baseline) > 45 && impact(projected) > impact(baseline));
  assert.equal(baseline.numericImpactMetrics, 0);
  assert.equal(baseline.hygieneChecks.find(({ label }) => label === "Standardized dates").status, "pass");
  assert.equal(computeGeneralAudit(chunkResume(improved.replace("monitor operations", "monitor 500 requests")), job).numericImpactMetrics, 1);
  assert.equal(substantiveChange("Built high-performance APIs, and services.", "built high performance APIs and services"), false);
  assert.equal(tailorWording("Built high-performance APIs.", "Built high performance APIs", [], [], true).rewritten, "Built high-performance APIs.");
  assert.equal(tailorWording("Built APIs.", "Built APIs for 500 users.", []).rewritten, "Built APIs.");
});

test("both scan modes preserve 17 source skills and export clean, clickable PDF and DOCX documents", async (t) => {
  const fetchOriginal = globalThis.fetch;
  let embeddingCalls = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!url.hostname.endsWith(".googleapis.com")) return fetchOriginal(input, init);
    const request = JSON.parse(init.body);
    if (/embed/i.test(url.pathname)) {
      embeddingCalls++;
      return Response.json({ embeddings: request.requests.map(() => ({ values: [1, 0] })) });
    }
    let data;
    try { data = JSON.parse(request.contents[0].parts[0].text); } catch {}
    let result;
    if (data?.rawText) { result = {
      contact: { fullName: "Casey Sample", headline: "Full Stack MERN Developer", email: "casey@example.test", phone: "+91-7000000000", location: "Bengaluru",
        links: social.map((url) => ({ label: url.includes("linkedin") ? "LinkedIn" : "GitHub", url })) },
      summary: "Full Stack MERN Developer who worked on web apps using React and Node.js.",
      skills: [{ category: "Frontend", items: skills.slice(0, 8) }, { category: "Backend and tools", items: skills.slice(8) }],
      experience: [{ title: "Full Stack Developer", company: "Sample Works", location: "", dateRange: "January 2021 November 2023",
        bullets: ["Carried out testing of REST APIs before release.", "Worked with designers to build browser layouts.", "Maintained a production portal that served 400 users."] }],
      projects: [{ name: "OPRYXA", role: "OPRYXA 1 Months 1 Months", url: projectUrl, techStack: ["React", "Express"],
        bullets: ["Developed OPRYXA, a lead-generation tool using React.", "Tracked rendering times with browser tooling."] }],
      education: [{ degree: "Example University | Grade | %", institution: "", dateRange: "September 2016 June 2020", grade: "" }],
      certifications: [], achievements: [],
    }; }
    else if (data?.rewrites) result = { decisions: data.rewrites.map(({ id }) => ({ id, supported: true, addedTechnologies: [] })) };
    else if (data?.bulletCandidates) result = { rewrites: [] };
    else if (data?.chunks) {
      const summary = data.chunks.find(({ section }) => section === "Summary");
      const work = data.chunks.find(({ section }) => section === "Experience");
      const skill = data.chunks.find(({ section }) => section === "Skills");
      const quote = (chunk, includes) => ({ chunkId: chunk.id, original: chunk.content.split("\n").find((line) => line.includes(includes)) });
      const api = quote(work, "Carried out testing");
      const design = quote(work, "Worked with designers");
      result = {
        contactInfo: { name: "Casey Sample", email: "", phone: "", location: "", links: ["LinkedIn", "GitHub"] },
        summary: { chunkId: summary.id, original: summary.content, rewritten: "Full Stack MERN Developer who contributed to web apps using React and Node.js." },
        experience: [{ heading: quote(work, "Sample Works"), role: "Full Stack Developer", company: "Sample Works", duration: "",
          bullets: [{ ...api, rewritten: "Tested REST APIs before release." }, { ...design, rewritten: "Collaborated with designers to build browser layouts." }] }],
        projects: [], skillCategories: [{ evidence: quote(skill, "Frontend:"), category: "Frontend", items: ["React"] }], suggestedSkills: [],
      };
    } else {
      result = { targetRoleTitle: "Full Stack Developer", mustHaveSkills: ["React", "REST APIs"], preferredSkills: ["Git"],
        keyResponsibilities: ["Test APIs before release."], domainConcepts: [] };
    }
    return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(result) }] }, finishReason: "STOP" }] });
  };
  const server = createApp("http://localhost:3000", { geminiApiKey: "synthetic-ats-fixture", bypassGuestLimit: true }).listen(0, "127.0.0.1");
  t.after(async () => {
    globalThis.fetch = fetchOriginal;
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/api/";
  const file = await fixturePdf();
  async function post(route, body) {
    const response = await fetch(base + route, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body),
      headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" } });
    assert.ok(response.ok, response.ok ? "" : await response.text());
    return response;
  }
  for (const mode of ["general", "job_match"]) {
    const form = new FormData();
    form.set("resume", new Blob([file], { type: "application/pdf" }), "fixture.pdf");
    form.set("guestId", randomUUID());
    form.set("mode", mode);
    if (mode === "job_match") form.set("jdText", "Full stack developer with React and REST APIs. Experience testing before releases, with Git preferred.");
    const { data: analysis } = await (await post("analyze", form)).json();
    assert.equal(analysis.mode, mode);
    assert.equal(analysis.baselineAudit.pillars.length, mode === "general" ? 5 : 6);
    if (mode === "general") assert.equal(analysis.roleTitle, "Full Stack MERN Developer");
    const { data: tailored } = await (await post("tailor", analysis)).json();
    assert.ok(tailored.projectedScore > analysis.baselineScore, mode + " " + analysis.baselineScore + " → " + tailored.projectedScore);
    assert.deepEqual(tailored.skills.originalCategories.flatMap(({ items }) => items), skills);
    assert.equal(tailored.contactInfo.phone, "+91-7000000000");
    assert.equal(tailored.contactInfo.email, "casey@example.test");
    assert.equal(tailored.experience[0].duration, "Jan 2021 – Nov 2023");
    assert.deepEqual(tailored.projects.map(({ name }) => name), ["OPRYXA"]);
    assert.ok(tailored.projects[0].bullets.some(({ rewritten }) => rewritten.includes("Developed OPRYXA")));
    if (mode === "general") assert.equal(embeddingCalls, 0);
    const resume = {
      contactInfo: tailored.contactInfo, summary: tailored.summary.rewritten, skills: tailored.skills.originalCategories,
      experience: tailored.experience.map(({ role, company, duration, bullets }) => ({ role, company, duration, bullets: bullets.map(({ rewritten }) => rewritten) })),
      projects: tailored.projects.map(({ name, techStack, links, bullets }) => ({ name, techStack, links, bullets: bullets.map(({ rewritten }) => rewritten) })),
    };
    const pdf = await post("export/pdf", resume);
    const docx = await post("export/docx", resume);
    const parser = new PDFParse({ data: Buffer.from(await pdf.arrayBuffer()) });
    try {
      const words = (await parser.getText()).text.replace(/\s+/g, " ");
      const links = (await parser.getInfo({ parsePageInfo: true })).pages.flatMap(({ links }) => links.map(({ url }) => url));
      const zip = unzipSync(new Uint8Array(await docx.arrayBuffer()));
      const xml = strFromU8(zip["word/document.xml"]);
      const relationships = strFromU8(zip["word/_rels/document.xml.rels"]);
      for (const skill of skills) {
        assert.ok(words.includes(skill), skill + " missing from PDF");
        assert.ok(xml.includes(skill), skill + " missing from DOCX");
      }
      for (const url of [...social, projectUrl]) {
        assert.ok(links.includes(url), url + " missing from PDF hyperlinks");
        assert.ok(relationships.includes(url), url + " missing from DOCX hyperlinks");
      }
      assert.doesNotMatch(xml, /<w:tbl[\s>]|822 Days|1 Months|Powered by/);
      assert.doesNotMatch(words, /822 Days|1 Months|Powered by/);
      assert.match(words, /•\s+Developed OPRYXA/);
      assert.match(xml, /• /);
    } finally {
      await parser.destroy();
    }
  }
  assert.ok(embeddingCalls > 0);
});
