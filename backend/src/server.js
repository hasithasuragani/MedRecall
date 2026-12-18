import fs from "node:fs/promises";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase, initializeDatabase } from "./config/db.js";
import { env, validateProductionEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { HindsightGateway } from "./integrations/hindsightClient.js";
import { SchemaMeta } from "./models/index.js";
import { migrateUsersAndRoles } from "./services/migrationService.js";
import { seedSyntheticDemoData } from "./services/seedService.js";
import { processPendingOutbox } from "./workers/memorySyncWorker.js";

async function start() {
  validateProductionEnv();
  await fs.mkdir(env.uploadDir, { recursive: true });
  await connectDatabase();
  await initializeDatabase({ SchemaMeta });
  const migrationRes = await migrateUsersAndRoles();
  if (migrationRes.flaggedLegacyUsers > 0 || migrationRes.backfilledUsers > 0) {
    logger.info("User role migration completed", migrationRes);
  }

  if (env.nodeEnv !== "production" && !env.mongodbUri && env.allowSyntheticSeed) {
    const seedRes = await seedSyntheticDemoData();
    logger.info("Synthetic demo seed check complete", seedRes);
  }

  const hindsightGateway = new HindsightGateway();
  const app = createApp({ hindsightGateway });

  // Immediately process any pending outbox items on startup when Hindsight is configured.
  if (env.memorySyncIntervalMs > 0) {
    processPendingOutbox({ hindsightGateway, batchSize: 25 })
      .then((count) => {
        if (count > 0) {
          logger.info("Initial outbox sync batch completed", { processed: count });
        }
      })
      .catch((err) => {
        logger.warn("Initial outbox sync batch failed", { error: err?.message });
      });
  }

  const server = app.listen(env.port, () => {
    logger.info("MedRecall API listening", { port: env.port, environment: env.nodeEnv });
  });

  let syncTimer = null;
  if (env.memorySyncIntervalMs > 0) {
    syncTimer = setInterval(() => {
      processPendingOutbox({ hindsightGateway, batchSize: 10 }).catch((err) => {
        logger.warn("Background memory sync tick failed", { error: err?.message });
      });
    }, env.memorySyncIntervalMs);
    syncTimer.unref();
  }

  const shutdown = async () => {
    logger.info("Shutting down MedRecall API");
    if (syncTimer) clearInterval(syncTimer);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  logger.error("Failed to start MedRecall API", { error: err?.message || String(err) });
  process.exit(1);
});
