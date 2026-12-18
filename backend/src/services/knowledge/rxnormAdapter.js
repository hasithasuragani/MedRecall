import { env } from "../../config/env.js";
import { fetchJsonWithRetry, withMedicalKnowledgeCache } from "./knowledgeCacheService.js";

function uniqueStrings(values) {
  return Array.from(new Set(values.map((v) => String(v || "").trim()).filter(Boolean)));
}

/**
 * Normalize a drug name via NIH RxNav / RxNorm REST API (and RxClass for therapeutic classes).
 * Detects multiple RxCUIs cleanly to surface ambiguous matches rather than guessing.
 */
export async function lookupRxNormConcept(
  queryName,
  {
    baseUrl = env.rxnavBaseUrl,
    fetchFn = globalThis.fetch,
    allowExternal = env.externalKnowledgeEnabled,
    forceRefresh = false,
  } = {}
) {
  const cleaned = String(queryName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (!cleaned) {
    return {
      source: "RXNORM",
      dataStatus: "EMPTY",
      content: null,
      errorDetail: "Empty medication name",
    };
  }

  const cacheKey = `RXNORM:${cleaned}`;
  const lookupUrl = `${baseUrl}/rxcui.json?name=${encodeURIComponent(cleaned)}&search=1`;

  return withMedicalKnowledgeCache({
    source: "RXNORM",
    cacheKey,
    normalizedMedicationId: cleaned,
    forceRefresh,
    allowExternal,
    fetcher: async () => {
      let rxcuiRes = await fetchJsonWithRetry({ url: lookupUrl, fetchFn });
      if (!rxcuiRes.ok) {
        return {
          dataStatus: "KNOWLEDGE_UNAVAILABLE",
          sourceUrl: lookupUrl,
          errorDetail: rxcuiRes.error || "RxNav lookup failed",
        };
      }

      let rxnormIds = rxcuiRes.data?.idGroup?.rxnormId || [];
      if (!rxnormIds.length) {
        // Fallback to approximateTerm search if exact name returned no ID
        const approxUrl = `${baseUrl}/approximateTerm.json?term=${encodeURIComponent(cleaned)}&maxEntries=4`;
        const approxRes = await fetchJsonWithRetry({ url: approxUrl, fetchFn });
        if (approxRes.ok) {
          const candidates = approxRes.data?.approximateGroup?.candidate || [];
          rxnormIds = uniqueStrings(candidates.map((c) => c.rxcui)).slice(0, 3);
        }
      }

      if (!rxnormIds.length) {
        return {
          dataStatus: "EMPTY",
          sourceUrl: lookupUrl,
          content: {
            query: queryName,
            rxcui: null,
            ingredients: [],
            brandNames: [],
            drugClasses: [],
            ambiguousMatches: [],
          },
        };
      }

      const primaryRxcui = String(rxnormIds[0]);
      const relatedUrl = `${baseUrl}/rxcui/${encodeURIComponent(primaryRxcui)}/related.json?tty=IN+PIN+MIN+BN+SCD+SBD`;
      const propsUrl = `${baseUrl}/rxcui/${encodeURIComponent(primaryRxcui)}/properties.json`;
      const classUrl = `${baseUrl}/rxclass/class/byRxcui.json?rxcui=${encodeURIComponent(primaryRxcui)}`;

      const [relatedRes, propsRes, classRes] = await Promise.all([
        fetchJsonWithRetry({ url: relatedUrl, fetchFn }),
        fetchJsonWithRetry({ url: propsUrl, fetchFn }),
        fetchJsonWithRetry({ url: classUrl, fetchFn }),
      ]);

      const ingredients = [];
      const brandNames = [];
      const ambiguousMatches = [];
      const conceptGroups = relatedRes.data?.relatedGroup?.conceptGroup || [];

      for (const group of conceptGroups) {
        const tty = group?.tty;
        const props = group?.conceptProperties || [];
        for (const p of props) {
          if (tty === "IN" || tty === "PIN" || tty === "MIN") {
            if (p.name) ingredients.push(String(p.name).toLowerCase());
          } else if (tty === "BN") {
            if (p.name) brandNames.push(String(p.name));
          }
        }
      }

      if (rxnormIds.length > 1) {
        for (const altId of rxnormIds.slice(0, 5)) {
          ambiguousMatches.push({ rxcui: String(altId) });
        }
      }

      const classList = classRes.data?.rxclassMinConceptList?.rxclassMinConcept || [];
      const drugClasses = uniqueStrings(
        classList
          .filter((c) => ["EPC", "ATC", "VA"].includes(c.classType))
          .map((c) => c.className)
      ).slice(0, 10);

      const propName = propsRes.data?.properties?.name || queryName;
      const propTty = propsRes.data?.properties?.tty || null;
      const propSynonym = propsRes.data?.properties?.synonym || null;

      return {
        dataStatus: "AVAILABLE",
        sourceRecordId: primaryRxcui,
        sourceUrl: propsUrl,
        content: {
          query: queryName,
          rxcui: primaryRxcui,
          displayName: propName,
          tty: propTty,
          synonym: propSynonym,
          ingredients: uniqueStrings(ingredients),
          brandNames: uniqueStrings(brandNames).slice(0, 10),
          drugClasses,
          ambiguousMatches: ambiguousMatches.length > 1 ? ambiguousMatches : [],
          isAmbiguous: ambiguousMatches.length > 1,
        },
      };
    },
  });
}
