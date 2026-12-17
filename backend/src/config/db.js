import fs from "node:fs/promises";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { env } from "./env.js";
import { logger } from "./logger.js";

let memoryServer = null;

export const CURRENT_SCHEMA_VERSION = "1.1.0";

export async function connectDatabase(uriOverride) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  let targetUri = (uriOverride ?? env.mongodbUri).trim();
  if (!targetUri) {
    if (env.nodeEnv === "production") {
      throw new Error("MONGODB_URI is required in production mode");
    }
    const isTest = env.nodeEnv === "test" || Boolean(process.env.VITEST);
    if (isTest) {
      memoryServer = await MongoMemoryServer.create();
    } else {
      await fs.mkdir(env.mongodbLocalDataDir, { recursive: true });
      memoryServer = await MongoMemoryServer.create({
        instance: {
          dbPath: env.mongodbLocalDataDir,
          storageEngine: "wiredTiger",
        },
      });
      logger.info("Started persistent local MongoDB instance", {
        dbPath: env.mongodbLocalDataDir,
      });
    }
    targetUri = memoryServer.getUri("medrecall");
  }

  await mongoose.connect(targetUri);
  logger.info("Connected to MongoDB", { dbName: mongoose.connection.name });
  return mongoose.connection;
}

export async function initializeDatabase({ SchemaMeta }) {
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.createCollection().catch(() => {}))
  );
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.syncIndexes().catch(() => {}))
  );

  await SchemaMeta.findOneAndUpdate(
    { _id: "medrecall_schema" },
    {
      $set: {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        updatedAt: new Date(),
      },
      $setOnInsert: {
        initializedAt: new Date(),
      },
    },
    { upsert: true, new: true }
  );
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export async function checkDbHealth() {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return false;
    }
    await mongoose.connection.db.admin().ping();
    return true;
  } catch {
    return false;
  }
}
