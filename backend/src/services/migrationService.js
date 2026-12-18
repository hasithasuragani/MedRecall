import mongoose from "mongoose";
import { RefreshToken, User } from "../models/index.js";
import { recordAudit } from "./auditService.js";

/**
 * Safely migrate legacy users without silently promoting or converting retired roles.
 * Any legacy SAFETY_REVIEWER account is deactivated and flagged for explicit admin reconciliation.
 */
export async function migrateUsersAndRoles() {
  const collection = mongoose.connection.collection("users");
  const legacyUsers = await collection
    .find({ role: "SAFETY_REVIEWER" })
    .toArray();

  let flaggedCount = 0;
  for (const legacy of legacyUsers) {
    await collection.updateOne(
      { _id: legacy._id },
      {
        $set: {
          role: null,
          legacyRole: "SAFETY_REVIEWER",
          pendingRoleReconciliation: true,
          isActive: false,
          updatedAt: new Date(),
        },
      }
    );

    await RefreshToken.updateMany(
      { userId: String(legacy._id), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await recordAudit({
      hospitalId: legacy.hospitalId || null,
      actorId: null,
      action: "LEGACY_ROLE_RECONCILIATION_REQUIRED",
      resourceType: "USER",
      resourceId: String(legacy._id),
      outcome: "SUCCESS",
      metadata: { legacyRole: "SAFETY_REVIEWER" },
    });

    flaggedCount += 1;
  }

  // Ensure existing local accounts have authProvider & emailVerified defaults
  const backfillRes = await User.updateMany(
    { authProvider: { $exists: false } },
    {
      $set: {
        authProvider: "LOCAL",
        emailVerified: false,
        pendingRoleReconciliation: false,
        updatedAt: new Date(),
      },
    }
  );

  return {
    flaggedLegacyUsers: flaggedCount,
    backfilledUsers: backfillRes.modifiedCount || 0,
  };
}

