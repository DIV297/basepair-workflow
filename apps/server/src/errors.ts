import type { ApiError } from "@pipeline/shared";
import type { ErrorRequestHandler, RequestParamHandler } from "express";
import { z } from "zod";

export class NotFoundError extends Error {
  constructor(resource: string) {
    super(`${resource} not found`);
  }
}

export function requireUuid(resource: string): RequestParamHandler {
  return (_req, _res, next, id) => {
    next(z.uuid().safeParse(id).success ? undefined : new NotFoundError(resource));
  };
}

export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const [status, body] = describe(error);
  if (status === 500) console.error(`${req.method} ${req.path} failed:`, error);
  res.status(status).json({ error: body } satisfies ApiError);
};

function describe(error: unknown): [number, ApiError["error"]] {
  if (error instanceof z.ZodError) {
    const issues = error.issues.map(({ path, message }) => ({
      path: path as (string | number)[],
      message,
    }));
    return [400, { message: issues[0]?.message ?? "Invalid request", issues }];
  }
  if (error instanceof NotFoundError) return [404, { message: error.message }];
  if (error instanceof Error) {
    // Raised by express.json() for malformed or oversized bodies.
    if ("status" in error && typeof error.status === "number" && error.status < 500) {
      return [error.status, { message: error.message }];
    }
    // Postgres cannot store NUL characters in text or jsonb.
    if ("code" in error && (error.code === "22P05" || error.code === "22021")) {
      return [400, { message: "Text contains unsupported characters" }];
    }
  }
  return [500, { message: "Something went wrong" }];
}
