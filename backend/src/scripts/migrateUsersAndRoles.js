import { connectDatabase, disconnectDatabase, initializeDatabase } from "../config/db.js";
import { logger } from "../config/logger.js";
import { SchemaMeta } from "../models/index.js";
import { migrateUsersAndRoles } from "../services/migrationService.js";

async function main() {
  await connectDatabase();
  await initializeDatabase({ SchemaMeta });
  const result = await migrateUsersAndRoles();
  logger.info("User and role migration finished", result);
  await disconnectDatabase();
}

main().catch((err) => {
  logger.error("Migration script failed", { error: err?.message || String(err) });
  process.exit(1);
});

