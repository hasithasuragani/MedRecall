import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { logger } from "../config/logger.js";
import { seedSyntheticDemoData } from "../services/seedService.js";

async function main() {
  await connectDatabase();
  const result = await seedSyntheticDemoData();
  logger.info("Synthetic seed script finished", result);
  await disconnectDatabase();
}

main().catch((err) => {
  logger.error("Seed script failed", { error: err?.message || String(err) });
  process.exit(1);
});
