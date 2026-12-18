import { env } from "../../config/env.js";
import { MedicalKnowledgeCache } from "../../models/index.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Execute an HTTP JSON request with timeout, Retry-After / transient retry, and explicit 429 handling.
 */
export async function fetchJsonWithRetry({
  url,
  timeoutMs = env.knowledgeApiTimeoutMs,
  retries = 1,
  headers = {},
  fetchFn = globalThis.fetch,
}) {
  let attempt = 0;
  while (attempt <= retries) {
    attempt += 1;
    try {
      const resp = await fetchFn(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "MedRecall-Clinical-Decision-Support/0.2",
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (resp.status === 429 || (resp.status >= 500 && resp.status < 600)) {
        const retryAfterSec = Number(resp.headers?.get?.("retry-after") || 0);
        if (attempt <= retries) {
          const delayMs = retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 1200) : 250 * attempt;
          await sleep(delayMs);
          continue;
        }
        return {
          ok: false,
          status: resp.status,
          rateLimited: resp.status === 429,
          data: null,
          error: resp.status === 429 ? "External API rate limit (429)" : `Upstream HTTP ${resp.status}`,
        };
      }

      if (resp.status === 404) {
        return { ok: true, status: 404, rateLimited: false, data: null, error: null };
      }

      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status,
          rateLimited: false,
          data: null,
          error: `Upstream HTTP ${resp.status}`,
        };
      }

      const data = await resp.json().catch(() => null);
      return { ok: true, status: resp.status, rateLimited: false, data, error: null };
    } catch (err) {
      if (attempt <= retries) {
        await sleep(200 * attempt);
        continue;
      }
      return {
        ok: false,
        status: 0,
        rateLimited: false,
        data: null,
        error: err?.message || "External knowledge request failed",
      };
    }
  }

  return { ok: false, status: 0, rateLimited: false, data: null, error: "Exhausted retries" };
}

/**
 * Retrieve cached knowledge or fetch fresh from an external adapter.
 * Preserves stale cached entries if upstream fails, otherwise returns KNOWLEDGE_UNAVAILABLE.
 */
export async function withMedicalKnowledgeCache({
  source,
  cacheKey,
  normalizedMedicationId,
  ttlHours = env.knowledgeCacheTtlHours,
  forceRefresh = false,
  allowExternal = env.externalKnowledgeEnabled,
  fetcher,
}) {
  const now = new Date();
  const cached = await MedicalKnowledgeCache.findOne({ cacheKey }).catch(() => null);

  if (cached && !forceRefresh && cached.expiresAt > now && cached.dataStatus !== "KNOWLEDGE_UNAVAILABLE") {
    return {
      source,
      dataStatus: cached.dataStatus,
      cacheStatus: "HIT",
      stale: false,
      content: cached.content,
      sourceRecordId: cached.sourceRecordId,
      sourceUrl: cached.sourceUrl,
      effectiveDate: cached.effectiveDate,
      retrievedAt: cached.retrievedAt,
      lastValidatedAt: cached.lastValidatedAt,
      expiresAt: cached.expiresAt,
      errorDetail: cached.errorDetail,
    };
  }

  if (!allowExternal) {
    if (cached && cached.content) {
      return {
        source,
        dataStatus: "STALE",
        cacheStatus: "STALE_OFFLINE_FALLBACK",
        stale: true,
        content: cached.content,
        sourceRecordId: cached.sourceRecordId,
        sourceUrl: cached.sourceUrl,
        effectiveDate: cached.effectiveDate,
        retrievedAt: cached.retrievedAt,
        lastValidatedAt: cached.lastValidatedAt,
        expiresAt: cached.expiresAt,
        errorDetail: "External knowledge lookups are disabled in this environment; using cached record.",
      };
    }
    return {
      source,
      dataStatus: "KNOWLEDGE_UNAVAILABLE",
      cacheStatus: "DISABLED",
      stale: false,
      content: null,
      sourceRecordId: null,
      sourceUrl: null,
      effectiveDate: null,
      retrievedAt: now,
      lastValidatedAt: now,
      expiresAt: now,
      errorDetail: "External medical knowledge lookups are disabled in this environment.",
    };
  }

  const fetched = await fetcher();

  if (fetched.dataStatus === "AVAILABLE" || fetched.dataStatus === "EMPTY") {
    const expiresAt = new Date(Date.now() + Math.max(1, ttlHours) * 60 * 60 * 1000);
    const saved = await MedicalKnowledgeCache.findOneAndUpdate(
      { cacheKey },
      {
        $set: {
          source,
          normalizedMedicationId: String(normalizedMedicationId || "").toLowerCase(),
          sourceRecordId: fetched.sourceRecordId || null,
          content: fetched.content ?? null,
          sourceUrl: fetched.sourceUrl || null,
          effectiveDate: fetched.effectiveDate || null,
          retrievedAt: now,
          lastValidatedAt: now,
          expiresAt,
          dataStatus: fetched.dataStatus,
          errorDetail: null,
        },
      },
      { upsert: true, new: true }
    ).catch(() => null);

    return {
      source,
      dataStatus: fetched.dataStatus,
      cacheStatus: "MISS_REFRESHED",
      stale: false,
      content: fetched.content ?? null,
      sourceRecordId: fetched.sourceRecordId || null,
      sourceUrl: fetched.sourceUrl || null,
      effectiveDate: fetched.effectiveDate || null,
      retrievedAt: saved?.retrievedAt || now,
      lastValidatedAt: saved?.lastValidatedAt || now,
      expiresAt: saved?.expiresAt || expiresAt,
      errorDetail: null,
    };
  }

  if (cached && cached.content) {
    return {
      source,
      dataStatus: "STALE",
      cacheStatus: "STALE_FALLBACK",
      stale: true,
      content: cached.content,
      sourceRecordId: cached.sourceRecordId,
      sourceUrl: cached.sourceUrl,
      effectiveDate: cached.effectiveDate,
      retrievedAt: cached.retrievedAt,
      lastValidatedAt: cached.lastValidatedAt,
      expiresAt: cached.expiresAt,
      errorDetail: fetched.errorDetail || "Upstream source unavailable; returning stale cached record.",
    };
  }

  return {
    source,
    dataStatus: "KNOWLEDGE_UNAVAILABLE",
    cacheStatus: "ERROR",
    stale: false,
    content: null,
    sourceRecordId: null,
    sourceUrl: fetched.sourceUrl || null,
    effectiveDate: null,
    retrievedAt: now,
    lastValidatedAt: now,
    expiresAt: now,
    errorDetail: fetched.errorDetail || `${source} is unavailable.`,
  };
}
