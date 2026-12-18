import "dotenv/config";
import path from "node:path";

const parseList = (value, fallback) => {
  const raw = value || fallback;
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 8000),
  mongodbUri: (process.env.MONGODB_URI || "").trim(),
  mongodbLocalDataDir: path.resolve(process.env.MONGODB_LOCAL_DATA_DIR || "./.local-mongodb"),
  allowSyntheticSeed: (process.env.ALLOW_SYNTHETIC_SEED || "true").toLowerCase() === "true",
  memorySyncIntervalMs: Number(process.env.MEMORY_SYNC_INTERVAL_MS || 15000),
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || "dev-insecure-access-secret-change-before-deploy-32",
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || "dev-insecure-refresh-secret-change-before-deploy-32",
  accessTokenExpireMinutes: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 30),
  refreshTokenExpireDays: Number(process.env.REFRESH_TOKEN_EXPIRE_DAYS || 7),
  hindsightBaseUrl: (process.env.HINDSIGHT_BASE_URL || "http://localhost:8888").replace(/\/+$/, ""),
  hindsightApiKey: process.env.HINDSIGHT_API_KEY || "",
  hindsightTimeoutMs: Math.round(Number(process.env.HINDSIGHT_TIMEOUT_SECONDS || 1.5) * 1000),
  uploadDir: path.resolve(process.env.UPLOAD_DIR || "./uploads"),
  uploadMaxBytes: Number(process.env.UPLOAD_MAX_BYTES || 10 * 1024 * 1024),
  llmApiKey: process.env.LLM_API_KEY || "",
  llmApiBaseUrl: process.env.LLM_API_BASE_URL || "",
  llmModel: process.env.LLM_MODEL || "",
  patternMinCaseThreshold: Number(process.env.PATTERN_MIN_CASE_THRESHOLD || 3),
  corsOrigins: parseList(process.env.CORS_ORIGIN, "http://localhost:5173"),
  frontendUrl: (process.env.FRONTEND_URL || parseList(process.env.CORS_ORIGIN, "http://localhost:5173")[0] || "http://localhost:5173").replace(/\/+$/, ""),
  googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
  googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
  googleCallbackUrl: (
    process.env.GOOGLE_CALLBACK_URL || "http://localhost:8000/api/v1/auth/google/callback"
  ).trim(),
};
