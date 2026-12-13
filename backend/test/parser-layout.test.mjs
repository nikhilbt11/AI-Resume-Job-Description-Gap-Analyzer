import assert from "node:assert/strict";
import { once } from "node:events";
import PDFDocument from "pdfkit";
import { test } from "node:test";
import { parseResumeDocument } from "../dist/services/parser.service.js";

function pdfWith(draw) {
  const document = new PDFDocument({ size: [612, 792], margin: 0 });
  const buffers = [];
  document.on("data", (chunk) => buffers.push(chunk));
  const finished = once(document, "end").then(() => Buffer.concat(buffers));
  draw(document);
  document.end();
  return finished;
}

test("orders a two-column sidebar independently from the main column", async () => {
  const file = await pdfWith((document) => {
    document.fontSize(10);
    ["Sidebar contact", "Languages", "English", "French"].forEach((line, index) => document.text(line, 36, 48 + index * 22));
    ["Main profile", "Work history", "Built an accessible platform", "Academic background"].forEach((line, index) => document.text(line, 300, 48 + index * 22));
  });
  const result = await parseResumeDocument(file);
  const text = result.chunks.map(({ content }) => content).join("\n");
  assert.ok(text.indexOf("Sidebar contact") < text.indexOf("Main profile"));
  assert.ok(text.indexOf("French") < text.indexOf("Main profile"));
  assert.ok(text.includes("Built an accessible platform"));
});

test("preserves single-column reading order when no gutter exists", async () => {
  const file = await pdfWith((document) => {
    document.fontSize(10);
    ["Candidate Name", "Profile", "Researching climate systems", "Academic Background", "MSc Environmental Science"].forEach((line, index) =>
      document.text(line, 54, 48 + index * 22));
  });
  const result = await parseResumeDocument(file);
  const text = result.chunks.map(({ content }) => content).join("\n");
  assert.ok(text.indexOf("Candidate Name") < text.indexOf("Researching climate systems"));
  assert.ok(text.indexOf("Researching climate systems") < text.indexOf("MSc Environmental Science"));
});

test("keeps an unheaded document lossless for the deterministic fallback", async () => {
  const file = await pdfWith((document) => {
    document.fontSize(10);
    ["Jordan Example", "Designer", "Created service blueprints", "University of Example", "BA Design"].forEach((line, index) =>
      document.text(line, 54, 48 + index * 22));
  });
  const result = await parseResumeDocument(file);
  const text = result.chunks.map(({ content }) => content).join("\n");
  for (const line of ["Jordan Example", "Created service blueprints", "University of Example", "BA Design"]) assert.ok(text.includes(line), line);
});
