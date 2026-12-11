import type { ErrorRequestHandler } from "express";

export type ApiResponse<T = never> =
  | { success: true; message: string; data: T }
  | { success: false; message: string; code?: string };

export class HttpError extends Error {
  constructor(public readonly status: number, message: string, public readonly code?: string) {
    super(message);
  }
}

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }

  if (error instanceof HttpError) {
    response.status(error.status).json({ success: false, message: error.message, code: error.code } satisfies ApiResponse);
    return;
  }

  const type = error && typeof error === "object" && "type" in error ? error.type : undefined;
  const clientError = {
    "entity.parse.failed": [400, "The request body must be valid JSON."],
    "entity.too.large": [413, "The request body is too large."],
    "encoding.unsupported": [415, "The request encoding is unsupported."],
    "charset.unsupported": [415, "The request character set is unsupported."],
    "request.aborted": [400, "The request was interrupted."],
    "request.size.invalid": [400, "The request body length is invalid."],
  } as const;
  if (typeof type === "string" && Object.hasOwn(clientError, type)) {
    const [status, message] = clientError[type as keyof typeof clientError];
    response.status(status).json({ success: false, message } satisfies ApiResponse);
    return;
  }

  console.error(error);
  response.status(500).json({ success: false, message: "An unexpected error occurred." } satisfies ApiResponse);
};
