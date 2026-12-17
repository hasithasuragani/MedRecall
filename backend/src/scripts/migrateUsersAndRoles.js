import { pathToFileURL } from "node:url";
import { connectDatabase, disconnectDatabase, initializeDatabase } from "../config/db.js";
import { logger } from "../config/logger.js";
import { RefreshToken, SchemaMeta, User } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";

/**
 * Safely migrate legacy SAFETY_REVIEWER accounts without silently granting another role,
 * and backfill authProvider/emailVerified defaults for pre-upgrade local accounts.
 */
export async function runRoleAndAuthMigration() {
  const legacyReviewers = await User.collection
    .find({ role: "SAFETY_REVIEWER" })
    .toArray();

  let migratedLegacyCount = 0;
  for (const legacy of legacyReviewers) {
    await User.collection.updateOne(
      { _id: legacy._id },
      {
        $set: {
          role: null,
          isActive: false,
          legacyRole: "SAFETY_REVIEWER",
          pendingRoleReconciliation: true,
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
      action: "LEGACY_ROLE_DISABLED_FOR_RECONCILIATION",
      resourceType: "USER",
      resourceId: String(legacy._id),
      outcome: "SUCCESS",
      metadata: { legacyRole: "SAFETY_REVIEWER" },
    });

    migratedLegacyCount += 1;
  }

  const backfillRes = await User.collection.updateMany(
    { authProvider: { $exists: false } },
    {
      $set: {
        authProvider: "LOCAL",
        emailVerified: true,
        pendingRoleReconciliation: false,
        legacyRole: null,
        updatedAt: new Date(),
      },
    }
  );

  return {
    migratedLegacyReviewers: migratedLegacyCount,
    backfilledUsers: backfillRes.modifiedCount || 0,
  };
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  connectDatabase()
    .then(async () => {
      await initializeDatabase({ SchemaMeta });
      const res = await runRoleAndAuthMigration();
      logger.info("MedRecall user/role migration completed", res);
      await disconnectDatabase();
    })
    .catch((err) => {
      logger.error("Migration failed", { error: err?.message || String(err) });
      process.exit(1);
    });
}

