import { env } from "../../config/env.js";
import { fetchJsonWithRetry, withMedicalKnowledgeCache } from "./knowledgeCacheService.js";

function clipSection(val, maxLen = 900) {
  if (!val) return null;
  const text = Array.isArray(val) ? val.join(" ") : String(val);
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}…` : cleaned;
}

/**
 * Retrieve FDA Drug Labeling sections (contraindications, warnings, interactions, adverse reactions)
 * via the OpenFDA Drug Label API.
 */
export async function lookupOpenFdaLabel(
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
    return { source: "OPENFDA_LABEL", dataStatus: "EMPTY", content: null };
  }

  const cacheKey = `OPENFDA_LABEL:${cleaned}`;
  const quoted = `"${cleaned.replace(/"/g, "")}"`;
  const searchExpr = `(openfda.generic_name:${quoted}+openfda.substance_name:${quoted}+openfda.brand_name:${quoted})`;
  const apiKeyParam = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
  const url = `${baseUrl}/label.json?search=${encodeURIComponent(searchExpr)}&limit=2${apiKeyParam}`;
  const publicRefUrl = `${baseUrl}/label.json?search=${encodeURIComponent(searchExpr)}&limit=2`;

  return withMedicalKnowledgeCache({
    source: "OPENFDA_LABEL",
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
          errorDetail: res.error || "OpenFDA Drug Label lookup failed",
        };
      }

      const results = Array.isArray(res.data?.results) ? res.data.results : [];
      if (!results.length) {
        return {
          dataStatus: "EMPTY",
          sourceUrl: publicRefUrl,
          content: { labels: [] },
        };
      }

      const labels = results.slice(0, 2).map((doc) => {
        const setId = doc.openfda?.spl_set_id?.[0] || doc.set_id || null;
        return {
          splSetId: setId,
          effectiveDate: doc.effective_time || null,
          brandNames: (doc.openfda?.brand_name || []).slice(0, 5),
          genericNames: (doc.openfda?.generic_name || []).slice(0, 5),
          substanceNames: (doc.openfda?.substance_name || []).slice(0, 5),
          indications: clipSection(doc.indications_and_usage),
          contraindications: clipSection(doc.contraindications),
          boxedWarning: clipSection(doc.boxed_warning),
          warningsAndPrecautions: clipSection(doc.warnings_and_precautions || doc.warnings),
          precautions: clipSection(doc.precautions),
          adverseReactions: clipSection(doc.adverse_reactions),
          drugInteractionsText: clipSection(doc.drug_interactions, 1800),
          specificPopulations: {
            pregnancy: clipSection(doc.pregnancy || doc.pregnancy_or_breast_feeding, 500),
            pediatricUse: clipSection(doc.pediatric_use, 500),
            geriatricUse: clipSection(doc.geriatric_use, 500),
            renalOrHepatic: clipSection(
              doc.use_in_specific_populations || doc.renal_impairment,
              600
            ),
          },
          sourceUrl: setId
            ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}`
            : publicRefUrl,
        };
      });

      return {
        dataStatus: "AVAILABLE",
        sourceRecordId: labels[0]?.splSetId || null,
        sourceUrl: labels[0]?.sourceUrl || publicRefUrl,
        effectiveDate: labels[0]?.effectiveDate || null,
        content: { labels },
      };
    },
  });
}
