import { env } from "../../config/env.js";
import { fetchJsonWithRetry } from "./knowledgeCacheService.js";

function extractSnippetAround(text, needle, radius = 180) {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(needle.toLowerCase());
  if (idx === -1) return null;
  const start = Math.max(0, idx - Math.floor(radius / 2));
  const end = Math.min(text.length, idx + needle.length + radius);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/**
 * Drug-Drug Interaction Evaluation Adapter:
 * - NIH RxNav Drug Interaction API (/REST/interaction/) was retired by NLM and returns 404.
 * - Supports an optional configured structured DDI provider via DDI_API_BASE_URL + DDI_API_KEY.
 * - When no external DDI database is configured, checks co-prescribed active medications against
 *   retrieved official FDA drug_interactions labeling text (strictly labeled OFFICIAL_DRUG_LABELING)
 *   and transparently marks external structured DDI coverage as NOT_CONFIGURED.
 * - Never invents interaction rules or asks an LLM to fabricate drug interactions.
 */
export async function evaluateDrugInteractions({
  targetMedication,
  targetIngredients = [],
  activePrescriptions = [],
  openFdaLabelResult = null,
  ddiApiBaseUrl = env.ddiApiBaseUrl,
  ddiApiKey = env.ddiApiKey,
  fetchFn = globalThis.fetch,
}) {
  const activeOtherRx = activePrescriptions.filter((rx) => {
    const ing = rx.medication?.normalizedIngredient;
    if (!ing) return true;
    return ing !== targetMedication?.normalizedIngredient;
  });

  const externalFindings = [];
  const labelSectionFindings = [];
  let structuredDdiStatus = "NOT_CONFIGURED";
  let structuredDdiNote =
    "NIH RxNav Drug Interaction API was retired by NLM (404), and no licensed structured DDI database (DDI_API_BASE_URL) is configured.";

  // 1. Optional configured structured DDI API
  if (ddiApiBaseUrl && activeOtherRx.length > 0) {
    const pairsQuery = activeOtherRx
      .map((rx) => rx.medication?.normalizedIngredient || rx.medication?.genericName)
      .filter(Boolean)
      .join(",");
    const targetQuery = targetIngredients[0] || targetMedication?.normalizedIngredient || "";
    const url = `${ddiApiBaseUrl}?target=${encodeURIComponent(targetQuery)}&concurrent=${encodeURIComponent(pairsQuery)}`;
    const headers = ddiApiKey ? { Authorization: `Bearer ${ddiApiKey}` } : {};
    const res = await fetchJsonWithRetry({ url, headers, fetchFn });

    if (!res.ok) {
      structuredDdiStatus = "KNOWLEDGE_UNAVAILABLE";
      structuredDdiNote = res.error || "Configured structured DDI API unavailable.";
    } else {
      structuredDdiStatus = res.data?.interactions?.length ? "AVAILABLE" : "EMPTY";
      structuredDdiNote = "Structured DDI provider responded.";
      for (const item of res.data?.interactions || []) {
        externalFindings.push({
          title: item.title || `Potential interaction with ${item.interactingDrug || "active medication"}`,
          interactingDrug: item.interactingDrug || null,
          severity: item.severity || "UNKNOWN",
          explanation: item.description || item.explanation || "",
          evidenceSource: "DRUG_INTERACTION_DATABASE",
          sourceRecordId: item.id || null,
          sourceUrl: item.sourceUrl || url,
          effectiveDate: item.updatedAt || null,
        });
      }
    }
  }

  // 2. Scan retrieved official FDA drug_interactions label sections for concurrent active medications
  const labels = openFdaLabelResult?.content?.labels || [];
  for (const label of labels) {
    const interactionText = label.drugInteractionsText;
    if (!interactionText) continue;

    for (const rx of activeOtherRx) {
      const medName = rx.medication?.genericName;
      const ing = rx.medication?.normalizedIngredient;
      const candidates = Array.from(
        new Set([ing, medName, ...(rx.medication?.ingredients || [])].filter((x) => x && x.length >= 4))
      );

      for (const term of candidates) {
        const snippet = extractSnippetAround(interactionText, term);
        if (snippet) {
          labelSectionFindings.push({
            title: `FDA label Drug Interactions section mentions ${rx.medication?.genericName || term}`,
            interactingPrescriptionId: rx.id,
            interactingMedication: rx.medication?.genericName || term,
            interactingIngredient: rx.medication?.normalizedIngredient || term,
            explanation: `Official FDA labeling for ${targetMedication?.genericName || "target medication"} references "${term}" in its Drug Interactions section: "${snippet}"`,
            evidenceSource: "OFFICIAL_DRUG_LABELING",
            sourceRecordId: label.splSetId || null,
            sourceUrl: label.sourceUrl || null,
            effectiveDate: label.effectiveDate || null,
          });
          break;
        }
      }
    }
  }

  return {
    structuredDdiStatus,
    structuredDdiNote,
    legacyRxNavNote: "NIH RxNav Drug Interaction API retired (404).",
    externalFindings,
    labelSectionFindings,
    activeConcurrentCount: activeOtherRx.length,
  };
}
