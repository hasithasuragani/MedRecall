import { getRequestId, logger, redactMapping } from "../config/logger.js";
import { AuditLog } from "../models/index.js";

/**
 * Persist an append-only audit entry without storing PHI in metadata.
 */
export async function recordAudit({
  hospitalId = null,
  actorId = null,
  action,
  resourceType,
  resourceId = null,
  outcome = "SUCCESS",
  metadata = {},
}) {
  try {
    return await AuditLog.create({
      hospitalId,
      actorId,
      action,
      resourceType,
      resourceId,
      requestId: getRequestId(),
      occurredAt: new Date(),
      outcome,
      metadata: redactMapping(metadata),
    });
  } catch (err) {
    logger.error("Failed to write audit log", { action, resourceType, error: err?.message });
    return null;
  }
}
