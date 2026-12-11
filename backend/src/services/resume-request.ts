import type { FinalResumePayload } from "../../contracts/resume-export.js";
import { HttpError } from "../api.js";
import { resumeValidationError } from "./resume-layout.js";

export function validateResume(value: unknown): asserts value is FinalResumePayload {
  const error = resumeValidationError(value);
  if (error) throw new HttpError(400, error);
}
