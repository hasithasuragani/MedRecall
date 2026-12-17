import { ZodError } from "zod";
import { getRequestId, logger } from "../config/logger.js";

export class ApiError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorPayload(code, message, details = null) {
  return {
    error: {
      code,
      message,
      details,
      requestId: getRequestId(),
    },
  };
}

export function notFoundHandler(req, _res, next) {
  next(new ApiError(404, "NOT_FOUND", `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res
      .status(err.statusCode)
      .json(errorPayload(err.code, err.message, err.details));
  }

  if (err instanceof ZodError) {
    return res
      .status(400)
      .json(errorPayload("VALIDATION_ERROR", "Request validation failed", err.issues));
  }

  if (err?.name === "ValidationError") {
    return res
      .status(400)
      .json(errorPayload("VALIDATION_ERROR", "Database validation failed", err.errors));
  }

  logger.error("Unhandled server error", { error: err?.message || "Unknown error" });
  return res
    .status(500)
    .json(errorPayload("INTERNAL_ERROR", "An unexpected server error occurred"));
}
