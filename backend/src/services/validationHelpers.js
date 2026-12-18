import { ApiError } from "../middleware/errorHandler.js";

/**
 * Parse bounded pagination query parameters strictly without producing NaN.
 */
export function parsePagination(query = {}, { defaultLimit = 25, maxLimit = 100 } = {}) {
  const rawLimit = query.limit === undefined || query.limit === "" ? defaultLimit : Number(query.limit);
  const rawPage = query.page === undefined || query.page === "" ? 1 : Number(query.page);

  if (!Number.isInteger(rawLimit) || rawLimit < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Query parameter 'limit' must be a positive integer");
  }
  if (!Number.isInteger(rawPage) || rawPage < 1) {
    throw new ApiError(400, "VALIDATION_ERROR", "Query parameter 'page' must be a positive integer");
  }

  return {
    limit: Math.min(rawLimit, maxLimit),
    page: rawPage,
  };
}

/**
 * Parse optional ISO or date query range parameters, rejecting malformed dates with 400.
 */
export function parseDateRange(from, to) {
  if (!from && !to) return null;
  const range = {};
  if (from) {
    const d = new Date(String(from));
    if (Number.isNaN(d.getTime())) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid 'from' date filter");
    }
    range.$gte = d;
  }
  if (to) {
    const d = new Date(String(to));
    if (Number.isNaN(d.getTime())) {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid 'to' date filter");
    }
    range.$lte = d;
  }
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    throw new ApiError(400, "VALIDATION_ERROR", "'from' date cannot be after 'to' date");
  }
  return range;
}
