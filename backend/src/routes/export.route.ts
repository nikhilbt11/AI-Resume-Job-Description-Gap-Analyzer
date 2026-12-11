import { json, Router } from "express";
import type { Request } from "express";
import type { FinalResumePayload } from "../../contracts/resume-export.js";
import { HttpError } from "../api.js";
import { generateDocxBuffer, generatePdfBuffer } from "../services/export.service.js";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, limit = 500): value is string {
  return typeof value === "string" && value.length <= limit && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/u.test(value);
}

function lines(value: unknown, limit = 120, characters = 10_000): value is string[] {
  return Array.isArray(value) && value.length <= limit && value.every((item: unknown) => text(item, characters));
}

function entries(value: unknown, validate: (entry: Record<string, unknown>) => boolean) {
  return Array.isArray(value) && value.length <= 120 &&
    value.every((item: unknown) => record(item) && validate(item));
}

function validateResume(value: unknown): asserts value is FinalResumePayload {
  if (!record(value) || !record(value.contactInfo)) throw new HttpError(400, "Provide contactInfo for the finalized resume.");
  const { name, email, phone, location, links } = value.contactInfo;
  if (!text(name) || !text(email) || !text(phone) || !text(location) || !lines(links, 24, 2048)) {
    throw new HttpError(400, "contactInfo must contain name, email, phone, location, and a links array.");
  }
  if (!text(value.summary, 40_000)) throw new HttpError(400, "Summary must be plain text.");
  if (!entries(value.experience, ({ role, company, duration, bullets }) =>
    text(role) && text(company) && text(duration) && lines(bullets))) {
    throw new HttpError(400, "Experience entries must contain role, company, duration, and a bullets array.");
  }
  if (!entries(value.projects, ({ name: project, techStack, bullets }) =>
    text(project) && lines(techStack, 120, 500) && lines(bullets))) {
    throw new HttpError(400, "Project entries must contain name, techStack, and a bullets array.");
  }
  if (!entries(value.skills, ({ category, items }) => text(category) && lines(items, 200, 500))) {
    throw new HttpError(400, "Skill entries must contain category and an items array.");
  }
  for (const key of ["education", "certifications", "activities", "achievements", "additionalInformation"]) {
    if (value[key] !== undefined && !lines(value[key])) {
      throw new HttpError(400, key + " must be an array of plain text entries.");
    }
  }
}

const exporters = {
  pdf: { mime: "application/pdf", generate: generatePdfBuffer },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", generate: generateDocxBuffer },
};

export function createExportRouter() {
  const router = Router();
  router.post("/:format", json({ limit: "512kb" }), async (
    request: Request<{ format: string }, unknown, unknown>, response,
  ) => {
    const { format } = request.params;
    if (format !== "pdf" && format !== "docx") throw new HttpError(404, "Export format not found.");
    if (!request.is("application/json")) throw new HttpError(415, "Send the finalized resume as application/json.");
    const resume = request.body;
    validateResume(resume);
    const { mime, generate } = exporters[format];
    const file = await generate(resume);
    response.set({
      "Content-Type": mime,
      "Content-Disposition": 'attachment; filename="Tailored_Resume.' + format + '"',
      "Cache-Control": "no-store",
    }).send(file);
  });
  return router;
}
