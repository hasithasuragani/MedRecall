import { runClinicalIntelligenceReview } from "./clinicalIntelligenceService.js";

/**
 * Verify Reflect AI summary claims strictly against authorized verified incident records.
 */
export function verifyReflectClaims(reflectRes, verifiedIncidents) {
  if (!reflectRes || reflectRes.status !== "ok" || !reflectRes.summary) {
    return { verified: false, summary: null, omittedUnsupported: false };
  }

  const verifiedIds = new Set(verifiedIncidents.map((i) => i.id));
  const citedIds = (reflectRes.basedOn || [])
    .map((ref) => {
      if (typeof ref === "string") return ref.split("_v")[0];
      return String(ref?.metadata?.source_incident_id || ref?.document_id || ref?.id || "").split(
        "_v"
      )[0];
    })
    .filter(Boolean);

  if (citedIds.length === 0) {
    return { verified: false, summary: null, omittedUnsupported: false };
  }

  const allCitationsValid = citedIds.every((id) => verifiedIds.has(id));
  if (!allCitationsValid) {
    return { verified: false, summary: null, omittedUnsupported: true };
  }

  const hasConfirmedRecord = verifiedIncidents.some((i) => i.causalityStatus === "CONFIRMED");
  if (!hasConfirmedRecord && /\bconfirmed\b/i.test(reflectRes.summary)) {
    return { verified: false, summary: null, omittedUnsupported: true };
  }

  return {
    verified: true,
    summary: reflectRes.summary,
    citedSourceIds: Array.from(new Set(citedIds)),
    omittedUnsupported: false,
  };
}

export async function runMedicationReview(params) {
  return runClinicalIntelligenceReview(params);
}
