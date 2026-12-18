import { env } from "../../config/env.js";
import { fetchJsonWithRetry, withMedicalKnowledgeCache } from "./knowledgeCacheService.js";

/**
 * Retrieve official SPL metadata from NIH DailyMed v2 REST API.
 */
export async function lookupDailyMedSpl(
  drugName,
  {
    baseUrl = env.dailymedBaseUrl,
    fetchFn = globalThis.fetch,
    allowExternal = env.externalKnowledgeEnabled,
    forceRefresh = false,
  } = {}
) {
  const cleaned = String(drugName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!cleaned) {
    return { source: "DAILYMED", dataStatus: "EMPTY", content: null };
  }

  const cacheKey = `DAILYMED:${cleaned}`;
  const splsUrl = `${baseUrl}/spls.json?drug_name=${encodeURIComponent(cleaned)}&pagesize=3`;

  return withMedicalKnowledgeCache({
    source: "DAILYMED",
    cacheKey,
    normalizedMedicationId: cleaned,
    forceRefresh,
    allowExternal,
    fetcher: async () => {
      const res = await fetchJsonWithRetry({ url: splsUrl, fetchFn });
      if (!res.ok) {
        return {
          dataStatus: "KNOWLEDGE_UNAVAILABLE",
          sourceUrl: splsUrl,
          errorDetail: res.error || "DailyMed SPL lookup failed",
        };
      }

      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      if (!rows.length) {
        return {
          dataStatus: "EMPTY",
          sourceUrl: splsUrl,
          content: { entries: [] },
        };
      }

      const entries = rows.slice(0, 3).map((item) => ({
        splSetId: item.setid || null,
        title: item.title || cleaned,
        publishedDate: item.published_date || null,
        splVersion: item.spl_version || null,
        sourceUrl: item.setid
          ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(item.setid)}`
          : splsUrl,
      }));

      return {
        dataStatus: "AVAILABLE",
        sourceRecordId: entries[0]?.splSetId || null,
        sourceUrl: entries[0]?.sourceUrl || splsUrl,
        effectiveDate: entries[0]?.publishedDate || null,
        content: { entries },
      };
    },
  });
}
