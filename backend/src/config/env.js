import dotenv from "dotenv";
import path from "node:path";

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  dotenv.config();
}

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
  memorySyncStaleMs: Number(process.env.MEMORY_SYNC_STALE_MS || 120000),
  trustProxy:
    process.env.TRUST_PROXY !== undefined
      ? process.env.TRUST_PROXY === "true"
        ? 1
        : process.env.TRUST_PROXY === "false"
          ? false
          : Number.isNaN(Number(process.env.TRUST_PROXY))
            ? process.env.TRUST_PROXY
            : Number(process.env.TRUST_PROXY)
      : process.env.NODE_ENV === "production"
        ? 1
        : false,
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || "dev-insecure-access-secret-change-before-deploy-32",
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || "dev-insecure-refresh-secret-change-before-deploy-32",
  accessTokenExpireMinutes: Number(process.env.ACCESS_TOKEN_EXPIRE_MINUTES || 30),
  refreshTokenExpireDays: Number(process.env.REFRESH_TOKEN_EXPIRE_DAYS || 7),
  hindsightBaseUrl: (process.env.HINDSIGHT_BASE_URL || "http://localhost:8888").replace(/\/+$/, ""),
  hindsightBankId: (process.env.HINDSIGHT_BANK_ID || "").trim(),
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
  externalKnowledgeEnabled:
    process.env.EXTERNAL_KNOWLEDGE_ENABLED !== undefined
      ? process.env.EXTERNAL_KNOWLEDGE_ENABLED.toLowerCase() === "true"
      : process.env.NODE_ENV !== "test" && !process.env.VITEST,
  rxnavBaseUrl: (process.env.RXNAV_BASE_URL || "https://rxnav.nlm.nih.gov/REST").replace(/\/+$/, ""),
  dailymedBaseUrl: (
    process.env.DAILYMED_BASE_URL || "https://dailymed.nlm.nih.gov/dailymed/services/v2"
  ).replace(/\/+$/, ""),
  openFdaBaseUrl: (process.env.OPENFDA_BASE_URL || "https://api.fda.gov/drug").replace(/\/+$/, ""),
  openFdaApiKey: (process.env.OPENFDA_API_KEY || "").trim(),
  ddiApiBaseUrl: (process.env.DDI_API_BASE_URL || "").trim().replace(/\/+$/, ""),
  ddiApiKey: (process.env.DDI_API_KEY || "").trim(),
  siderDataPath: (process.env.SIDER_DATA_PATH || "").trim(),
  knowledgeApiTimeoutMs: Number(process.env.KNOWLEDGE_API_TIMEOUT_MS || 4000),
  knowledgeCacheTtlHours: Number(process.env.KNOWLEDGE_CACHE_TTL_HOURS || 24),
};

export function validateProductionEnv(config = env) {
  if (config.nodeEnv !== "production") return;
  if (!config.mongodbUri) {
    throw new Error("MONGODB_URI is required in production mode");
  }
  if (
    !config.jwtAccessSecret ||
    config.jwtAccessSecret.startsWith("dev-insecure-") ||
    config.jwtAccessSecret.length < 32
  ) {
    throw new Error("A strong JWT_ACCESS_SECRET (min 32 chars) is required in production mode");
  }
  if (
    !config.jwtRefreshSecret ||
    config.jwtRefreshSecret.startsWith("dev-insecure-") ||
    config.jwtRefreshSecret.length < 32
  ) {
    throw new Error("A strong JWT_REFRESH_SECRET (min 32 chars) is required in production mode");
  }
}
