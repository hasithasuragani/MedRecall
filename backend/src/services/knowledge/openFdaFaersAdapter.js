import { env } from "../../config/env.js";
import { fetchJsonWithRetry, withMedicalKnowledgeCache } from "./knowledgeCacheService.js";

export const FAERS_LIMITATION =
  "Spontaneous FAERS reports do not establish causality and cannot be used to estimate the incidence or probability of an adverse reaction.";

/**
 * Retrieve public spontaneous adverse-event reaction counts via OpenFDA FAERS API.
 * Strictly avoids calculating risk probabilities, percentages, or causal claims.
 */
export async function lookupOpenFdaFaers(
  genericOrIngredient,
  {
    baseUrl = env.openFdaBaseUrl,
    apiKey = env.openFdaApiKey,
    fetchFn = globalThis.fetch,
    allowExternal = env.externalKnowledgeEnabled,
    forceRefresh = false,
  } = {}
) {
  const cleaned = String(genericOrIngredient || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!cleaned) {
    return { source: "OPENFDA_FAERS", dataStatus: "EMPTY", content: null };
  }

  const cacheKey = `OPENFDA_FAERS:${cleaned}`;
  const quoted = `"${cleaned.replace(/"/g, "")}"`;
  const searchExpr = `(patient.drug.openfda.generic_name:${quoted}+patient.drug.medicinalproduct:${quoted})`;
  const apiKeyParam = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
  const url = `${baseUrl}/event.json?search=${encodeURIComponent(searchExpr)}&count=patient.reaction.reactionmeddrapt.exact&limit=10${apiKeyParam}`;
  const publicRefUrl = `${baseUrl}/event.json?search=${encodeURIComponent(searchExpr)}&count=patient.reaction.reactionmeddrapt.exact&limit=10`;

  return withMedicalKnowledgeCache({
    source: "OPENFDA_FAERS",
    cacheKey,
    normalizedMedicationId: cleaned,
    forceRefresh,
    allowExternal,
    fetcher: async () => {
      const res = await fetchJsonWithRetry({ url, fetchFn });
      if (!res.ok) {
        return {
          dataStatus: "KNOWLEDGE_UNAVAILABLE",
          sourceUrl: publicRefUrl,
          errorDetail: res.error || "OpenFDA FAERS lookup failed",
        };
      }

      const terms = Array.isArray(res.data?.results) ? res.data.results : [];
      if (!terms.length) {
        return {
          dataStatus: "EMPTY",
          sourceUrl: publicRefUrl,
          content: {
            topReportedReactions: [],
            limitation: FAERS_LIMITATION,
          },
        };
      }

      const topReportedReactions = terms.slice(0, 10).map((t) => ({
        reactionTerm: String(t.term || "").trim(),
        spontaneousReportCount: Number(t.count || 0),
      }));

      return {
        dataStatus: "AVAILABLE",
        sourceRecordId: `faers:${cleaned}`,
        sourceUrl: publicRefUrl,
        effectiveDate: res.data?.meta?.last_updated || null,
        content: {
          topReportedReactions,
          metaLastUpdated: res.data?.meta?.last_updated || null,
          limitation: FAERS_LIMITATION,
        },
      };
    },
  });
}
