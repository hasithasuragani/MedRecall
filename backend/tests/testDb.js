import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import { flushOverviewRefreshes } from "../src/services/patientOverviewService.js";
import mongoose from "mongoose";

export async function setupTestDatabase() {
  await connectDatabase("");
}

export async function clearTestDatabase() {
  await flushOverviewRefreshes();
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function teardownTestDatabase() {
  await disconnectDatabase();
}
