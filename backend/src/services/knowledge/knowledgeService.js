import { env } from "../../config/env.js";
import { lookupDailyMedSpl } from "./dailymedAdapter.js";
import { evaluateDrugInteractions } from "./drugInteractionAdapter.js";
import { FAERS_LIMITATION, lookupOpenFdaFaers } from "./openFdaFaersAdapter.js";
import { lookupOpenFdaLabel } from "./openFdaLabelAdapter.js";
import { lookupRxNormConcept } from "./rxnormAdapter.js";
import { lookupSiderEvidence } from "./siderAdapter.js";

/**
 * Retrieve and combine all general medical knowledge sources (Source B) for a medication
 * and optional concurrent active prescriptions. Fails gracefully per provider.
 */
export async function retrieveGeneralMedicalKnowledge({
  targetMedication,
  normalizedIdentity,
  activePrescriptions = [],
  fetchFn = globalThis.fetch,
  allowExternal = env.externalKnowledgeEnabled,
  forceRefresh = false,
} = {}) {
  const queryTerms = Array.from(
    new Set(
      [
        targetMedication?.genericName,
        normalizedIdentity?.normalizedIngredient,
        ...(normalizedIdentity?.ingredients || []),
      ]
        .filter(Boolean)
        .map((s) => String(s).trim())
    )
  );
  const primaryTerm =
    queryTerms[0] || targetMedication?.normalizedIngredient || targetMedication?.genericName || "";

  const adapterOpts = { fetchFn, allowExternal, forceRefresh };

  const [rxnormSettled, dailyMedSettled, openFdaLabelSettled, openFdaFaersSettled, siderSettled] =
    await Promise.allSettled([
      lookupRxNormConcept(primaryTerm, adapterOpts),
      lookupDailyMedSpl(primaryTerm, adapterOpts),
      lookupOpenFdaLabel(primaryTerm, adapterOpts),
      lookupOpenFdaFaers(primaryTerm, adapterOpts),
      lookupSiderEvidence(
        normalizedIdentity?.ingredients?.length
          ? normalizedIdentity.ingredients
          : [primaryTerm]
      ),
    ]);

  const unpack = (settled, source) =>
    settled.status === "fulfilled"
      ? settled.value
      : {
          source,
          dataStatus: "KNOWLEDGE_UNAVAILABLE",
          stale: false,
          content: null,
          errorDetail: settled.reason?.message || `${source} failed`,
        };

  const rxnorm = unpack(rxnormSettled, "RXNORM");
  const dailymed = unpack(dailyMedSettled, "DAILYMED");
  const openFdaLabel = unpack(openFdaLabelSettled, "OPENFDA_LABEL");
  const openFdaFaers = unpack(openFdaFaersSettled, "OPENFDA_FAERS");
  const sider = unpack(siderSettled, "SIDER");

  const interactions = await evaluateDrugInteractions({
    targetMedication,
    targetIngredients: normalizedIdentity?.ingredients || [],
    activePrescriptions,
    openFdaLabelResult: openFdaLabel,
    fetchFn,
  });

  // Deduplicate DailyMed SPL entries already covered by OpenFDA splSetId
  const openFdaSetIds = new Set(
    (openFdaLabel.content?.labels || []).map((l) => l.splSetId).filter(Boolean)
  );
  const dailyMedUniqueEntries = (dailymed.content?.entries || []).filter(
    (entry) => !entry.splSetId || !openFdaSetIds.has(entry.splSetId)
  );

  const mergedDrugClasses = Array.from(
    new Set([
      ...(normalizedIdentity?.drugClasses || []),
      ...(rxnorm.content?.drugClasses || []),
    ])
  );

  const mergedIngredients = Array.from(
    new Set([
      ...(normalizedIdentity?.ingredients || []),
      ...(rxnorm.content?.ingredients || []),
    ])
  );

  const providerStatuses = {
    rxnorm: {
      status: rxnorm.dataStatus,
      stale: Boolean(rxnorm.stale),
      cacheStatus: rxnorm.cacheStatus || null,
      retrievedAt: rxnorm.retrievedAt || null,
      errorDetail: rxnorm.errorDetail || null,
    },
    dailymed: {
      status: dailymed.dataStatus,
      stale: Boolean(dailymed.stale),
      cacheStatus: dailymed.cacheStatus || null,
      retrievedAt: dailymed.retrievedAt || null,
      errorDetail: dailymed.errorDetail || null,
    },
    openfdaLabel: {
      status: openFdaLabel.dataStatus,
      stale: Boolean(openFdaLabel.stale),
      cacheStatus: openFdaLabel.cacheStatus || null,
      retrievedAt: openFdaLabel.retrievedAt || null,
      errorDetail: openFdaLabel.errorDetail || null,
    },
    openfdaFaers: {
      status: openFdaFaers.dataStatus,
      stale: Boolean(openFdaFaers.stale),
      cacheStatus: openFdaFaers.cacheStatus || null,
      retrievedAt: openFdaFaers.retrievedAt || null,
      errorDetail: openFdaFaers.errorDetail || null,
    },
    drugInteractions: {
      status: interactions.structuredDdiStatus,
      note: interactions.structuredDdiNote,
    },
    sider: {
      status: sider.dataStatus,
      note: sider.errorDetail || null,
    },
  };

  return {
    retrievedAt: new Date().toISOString(),
    normalization: {
      query: primaryTerm,
      rxCui: rxnorm.content?.rxcui || normalizedIdentity?.rxCui || null,
      ingredients: mergedIngredients,
      drugClasses: mergedDrugClasses,
      isAmbiguous: Boolean(rxnorm.content?.isAmbiguous),
      ambiguousMatches: rxnorm.content?.ambiguousMatches || [],
      sourceUrl: rxnorm.sourceUrl || null,
      status: rxnorm.dataStatus,
    },
    labeling: {
      openFdaLabels: openFdaLabel.content?.labels || [],
      dailyMedEntries: dailyMedUniqueEntries,
      allDailyMedEntries: dailymed.content?.entries || [],
      status:
        openFdaLabel.dataStatus === "AVAILABLE" || dailymed.dataStatus === "AVAILABLE"
          ? "AVAILABLE"
          : openFdaLabel.dataStatus === "STALE" || dailymed.dataStatus === "STALE"
            ? "STALE"
            : openFdaLabel.dataStatus === "EMPTY" && dailymed.dataStatus === "EMPTY"
              ? "EMPTY"
              : "KNOWLEDGE_UNAVAILABLE",
    },
    faers: {
      status: openFdaFaers.dataStatus,
      topReportedReactions: openFdaFaers.content?.topReportedReactions || [],
      metaLastUpdated: openFdaFaers.content?.metaLastUpdated || null,
      sourceUrl: openFdaFaers.sourceUrl || null,
      limitation: openFdaFaers.content?.limitation || FAERS_LIMITATION,
    },
    interactions,
    sider: {
      status: sider.dataStatus,
      evaluation: sider.content || null,
      findings: sider.content?.findings || [],
      note: sider.errorDetail || null,
    },
    providerStatuses,
  };
}
