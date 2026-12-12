import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import mongoose from "mongoose";
import { PDFParse } from "pdf-parse";
import { createApp } from "../dist/app.js";
import { connectDatabase } from "../dist/database.js";
import { createAuth } from "../dist/middleware/auth.middleware.js";
import { Scan } from "../dist/models/scan.model.js";
import { User } from "../dist/models/user.model.js";
import { estimateResumePages, generateDocxBuffer, generatePdfBuffer } from "../dist/services/export.service.js";

const draft = {
  contactInfo: {
    name: "Mira Example", phone: "", email: "mira@example.test", location: "Bengaluru",
    links: ["https://github.com/example", "https://www.linkedin.com/in/example/"],
  },
  summary: "Summary belongs above relevant work.",
  skills: [
    { category: "Frontend", items: ["TypeScript", "React", "UI Components"] },
    { category: "Testing & QA", items: ["Automated Testing", "Accessibility Testing"] },
  ],
  experience: [{ role: "Engineer", company: "Studio Example", duration: "Jan 2022 – Present",
    bullets: ["Built accessible reporting interfaces, including Responsive Layouts.", "Improved performance of the dashboard."] }],
  projects: [{ name: "Studio", duration: "Mar 2024", techStack: ["TypeScript"], bullets: ["Déployé an editable portfolio."] }],
  certifications: ["Should be hidden"],
  education: ["Example University"],
  activities: ["Mentorship"],
  additionalInformation: ["Languages: English,"],
  styleConfig: { fontFamily: "Calibri", fontSize: "compact", accentColor: "#065f46",
    sectionOrder: ["projects", "skills", "experience", "summary", "certifications", "extras", "education"], hiddenSections: ["certifications"] },
};

test("studio exports preserve edited content, section ordering, visibility, styling, and A4 pagination", async () => {
  const expected = ["PROJECTS", "SKILLS", "EXPERIENCE", "SUMMARY", "EXTRA-CURRICULAR ACTIVITIES", "ADDITIONAL INFORMATION", "EDUCATION"];
  const [pdf, docx, estimate] = await Promise.all([generatePdfBuffer(draft), generateDocxBuffer(draft), estimateResumePages(draft)]);
  const parser = new PDFParse({ data: pdf });
  try {
    const parsed = await parser.getText();
    const xml = strFromU8(unzipSync(docx)["word/document.xml"]);
    for (const document of [parsed.text, xml]) {
      let at = -1;
      for (const label of expected) {
        const next = document.indexOf(label);
        assert.ok(next > at, label);
        at = next;
      }
      assert.doesNotMatch(document, /Should be hidden|CERTIFICATIONS|English,/);
      assert.match(document, /Automated Testing/);
      assert.match(document, /Accessibility Testing/);
      assert.match(document, /UI Components/);
      assert.match(document, /Built accessible reporting interfaces, including Responsive Layouts/);
      assert.match(document, /Mar 2024/);
      assert.match(document, /Déployé/);
      assert.ok(document.indexOf("Built accessible") < document.indexOf("Improved performance"));
    }
    assert.match(xml, /Calibri/);
    assert.match(xml, /065f46/i);
    assert.match(xml, /w:w="11906".*w:h="16838"/);
    assert.equal(parsed.total, estimate);
  } finally {
    await parser.destroy();
  }

  const multiPage = { ...draft, experience: [{ ...draft.experience[0],
    bullets: Array.from({ length: 85 }, (_, i) => "Developed reporting workflow number " + (i + 1) + " to measure accessibility across shared tools."),
  }] };
  const estimateLong = await estimateResumePages(multiPage);
  assert.ok(estimateLong >= 2);
});

const mongo = process.env.STUDIO_TEST_MONGO_URI;
test("studio drafts are private, validated, and restored from saved scans", { skip: !mongo }, async (t) => {
  const name = "resume_gap_studio_test_" + randomUUID().replaceAll("-", "");
  const uri = new URL(mongo);
  uri.pathname = "/" + name;
  const jwtSecret = "studio-test-local-jwt-secret-keep-private";
  await connectDatabase(uri.href);
  const server = createApp("http://localhost:3000", { jwtSecret }).listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  await once(server, "listening");
  const alice = await User.create({ name: "Alice", email: "alice@example.test" });
  const bob = await User.create({ name: "Bob", email: "bob@example.test" });
  const scan = await Scan.create({ scanId: randomUUID(), digest: "fixture", userId: alice.id, roleTitle: "Engineer", jdText: "A saved job description.",
    baselineScore: 55, projectedScore: 70, matchedKeywords: [], missingKeywords: [], analysis: {}, tailoredResult: {}, state: "complete" });
  const path = "http://127.0.0.1:" + server.address().port + "/api/scans/" + scan.id;
  const auth = createAuth(jwtSecret);
  async function request(user, body) {
    return fetch(path, { method: body ? "PATCH" : "GET",
      headers: { "Content-Type": "application/json", ...(user ? { Authorization: "Bearer " + auth.tokenFor(user.id) } : {}) },
      body: body ? JSON.stringify(body) : undefined });
  }
  assert.equal((await request(undefined, draft)).status, 401);
  assert.equal((await request(bob, draft)).status, 404);
  assert.equal((await request(alice, { ...draft, styleConfig: { accentColor: "#ff00ff" } })).status, 400);
  assert.equal((await request(alice, draft)).status, 200);
  const loaded = await (await request(alice)).json();
  assert.deepEqual(loaded.data.draft, draft);
  assert.equal(loaded.data.projectedScore, 70);
});
