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

  if (err?.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res
        .status(413)
        .json(errorPayload("FILE_TOO_LARGE", "Uploaded file exceeds maximum allowed size"));
    }
    return res
      .status(400)
      .json(errorPayload("UPLOAD_ERROR", err.message || "File upload failed"));
  }

  if (err?.name === "CastError") {
    return res
      .status(400)
      .json(errorPayload("INVALID_ID", "Malformed identifier provided"));
  }

  if (err?.code === 11000) {
    return res
      .status(409)
      .json(errorPayload("DUPLICATE_CONFLICT", "A conflicting record already exists"));
  }

  if (err instanceof RangeError) {
    return res
      .status(400)
      .json(errorPayload("VALIDATION_ERROR", "Invalid date or numeric range"));
  }

  logger.error("Unhandled server error", { error: err?.message || "Unknown error" });
  return res
    .status(500)
    .json(errorPayload("INTERNAL_ERROR", "An unexpected server error occurred"));
}
