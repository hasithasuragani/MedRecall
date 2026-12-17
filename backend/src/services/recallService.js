import {
  Intervention,
  Medication,
  MedicationIncident,
  MedicationReview,
  Outcome,
  Patient,
  PatientAllergy,
} from "../models/index.js";
import { recordAudit } from "./auditService.js";
import { resolveMedicationIdentity } from "./medNormalizer.js";

const DEFAULT_LIMITATIONS = [
  "A suspected or probable reaction does not establish causality.",
  "Historical evidence does not determine current suitability or prescribe treatment.",
  "MedRecall supports clinician review and does not replace clinical judgement.",
];

async function hydrateEvidenceForIncidents(incidents) {
  if (!incidents.length) return [];

  const incidentIds = incidents.map((i) => i.id);
  const medIds = Array.from(new Set(incidents.map((i) => i.medicationId).filter(Boolean)));

  const [interventions, outcomes, meds] = await Promise.all([
    Intervention.find({ incidentId: { $in: incidentIds } }).sort({ performedAt: 1 }),
    Outcome.find({ incidentId: { $in: incidentIds } }).sort({ observedAt: 1 }),
    Medication.find({ _id: { $in: medIds } }),
  ]);

  const medMap = new Map(meds.map((m) => [m.id, m]));
  const ivMap = new Map();
  for (const iv of interventions) {
    const arr = ivMap.get(iv.incidentId) || [];
    arr.push(iv);
    ivMap.set(iv.incidentId, arr);
  }
  const outMap = new Map();
  for (const o of outcomes) {
    const arr = outMap.get(o.incidentId) || [];
    arr.push(o);
    outMap.set(o.incidentId, arr);
  }

  return incidents.map((inc) => {
    const med = inc.medicationId ? medMap.get(inc.medicationId) : null;
    const ivs = ivMap.get(inc.id) || [];
    const outs = outMap.get(inc.id) || [];
    const latestIv = ivs[ivs.length - 1];
    const latestOut = outs[outs.length - 1];

    return {
      sourceIncidentId: inc.id,
      sourceDocumentId: inc.sourceDocumentId || null,
      medication: med ? `${med.genericName} (${med.normalizedIngredient})` : "Unspecified",
      incidentType: inc.incidentType,
      description: inc.description,
      severity: inc.severity,
      causalityStatus: inc.causalityStatus,
      verificationStatus: inc.verificationStatus,
      reportedSource: inc.reportedSource || "CLINICIAN",
      intervention: latestIv
        ? `${latestIv.interventionType}: ${latestIv.description}`
        : "No intervention recorded",
      outcome: latestOut
        ? `${latestOut.outcomeStatus}: ${latestOut.description}`
        : "NOT_DOCUMENTED",
      occurredAt: (inc.occurredAt || inc.createdAt).toISOString(),
    };
  });
}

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
    // No explicit source attributions returned by Reflect; keep deterministic summary without failing recall.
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

export async function runMedicationReview({
  hospitalId,
  patientId,
  medicationId,
  encounterId = null,
  clinicianId,
  reviewContext = "",
  hindsightGateway,
}) {
  const startedAtMs = Date.now();

  const [patient, targetMed] = await Promise.all([
    Patient.findOne({ _id: patientId, deletedAt: null }),
    Medication.findById(medicationId),
  ]);

  if (!patient) {
    return { notFound: "PATIENT" };
  }
  if (patient.hospitalId !== hospitalId) {
    return { forbiddenTenant: patient.hospitalId, resourceType: "PATIENT", resourceId: patient.id };
  }
  if (!targetMed) {
    return { notFound: "MEDICATION" };
  }

  const identity = await resolveMedicationIdentity(
    targetMed.normalizedIngredient || targetMed.genericName
  );
  const matchingMedIds = Array.from(new Set([targetMed.id, ...identity.matchedCatalogIds]));

  const [structuredIncidents, matchingAllergies] = await Promise.all([
    MedicationIncident.find({
      hospitalId,
      patientId: patient.id,
      medicationId: { $in: matchingMedIds },
      verificationStatus: { $ne: "REJECTED" },
      deletedAt: null,
    }).sort({ occurredAt: -1, createdAt: -1 }),
    PatientAllergy.find({
      hospitalId,
      patientId: patient.id,
      normalizedIngredient: identity.normalizedIngredient,
      verificationStatus: { $ne: "REJECTED" },
    }).sort({ recordedAt: -1 }),
  ]);

  const verifiedStructured = structuredIncidents.filter((i) =>
    ["VERIFIED", "CORRECTED"].includes(i.verificationStatus)
  );

  // Contextual recall from isolated patient Hindsight bank
  const recallRes = await hindsightGateway.recallPatient(hospitalId, patient.id, {
    query: `${targetMed.genericName} ${reviewContext}`.trim(),
    activeIngredient: identity.normalizedIngredient,
    limit: 10,
  });

  // Resolve and verify every memory reference against MongoDB for this patient & tenant
  const candidateIds = Array.from(
    new Set(
      recallRes.items
        .map((item) => item.metadata?.source_incident_id || item.documentId)
        .filter(Boolean)
        .map((id) => String(id).split("_v")[0])
    )
  );

  let resolvedFromMemory = [];
  let unresolvedCount = 0;
  if (candidateIds.length > 0) {
    const found = await MedicationIncident.find({
      _id: { $in: candidateIds },
      hospitalId,
      patientId: patient.id,
      verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
      deletedAt: null,
    });
    const foundIds = new Set(found.map((f) => f.id));
    resolvedFromMemory = found;
    unresolvedCount = candidateIds.filter((id) => !foundIds.has(id)).length;
  }

  // Merge verified structured incidents + verified resolved memory incidents (deduped by ID)
  const mergedMap = new Map();
  for (const inc of verifiedStructured) mergedMap.set(inc.id, inc);
  for (const inc of resolvedFromMemory) mergedMap.set(inc.id, inc);
  const verifiedEvidenceIncidents = Array.from(mergedMap.values());

  // Optional Reflect summary with strict claim-to-source verification
  let reflectOutcome = { verified: false, summary: null, omittedUnsupported: false };
  if (
    recallRes.memoryStatus === "SUCCESS" &&
    verifiedEvidenceIncidents.length > 0 &&
    typeof hindsightGateway.reflectPatient === "function"
  ) {
    const reflectRes = await hindsightGateway.reflectPatient(hospitalId, patient.id, {
      query: `Summarize verified medication experiences for ${identity.normalizedIngredient} preserving uncertainty labels and source IDs.`,
    });
    reflectOutcome = verifyReflectClaims(reflectRes, verifiedEvidenceIncidents);
  }

  const [evidence, unverifiedStructured] = await Promise.all([
    hydrateEvidenceForIncidents(verifiedEvidenceIncidents),
    hydrateEvidenceForIncidents(
      structuredIncidents.filter((i) => ["DRAFT", "PENDING_REVIEW"].includes(i.verificationStatus))
    ),
  ]);

  let retrievalStatus = "EMPTY";
  const limitations = [...DEFAULT_LIMITATIONS];

  if (recallRes.memoryStatus === "UNAVAILABLE") {
    retrievalStatus = "UNAVAILABLE";
    limitations.unshift(
      "Memory service unavailable; historical recall could not be completed. Showing available structured records only."
    );
  } else if (unresolvedCount > 0 || reflectOutcome.omittedUnsupported) {
    retrievalStatus = "PARTIAL";
    limitations.unshift(
      "Some retrieved memory or summary claims could not be verified against authoritative source records and were omitted."
    );
  } else if (
    evidence.length > 0 ||
    unverifiedStructured.length > 0 ||
    matchingAllergies.length > 0
  ) {
    retrievalStatus = "SUCCESS";
  }

  let alertCategory = "NO_RELEVANT_HISTORY";
  let summary = "No relevant historical experience was retrieved from the available records.";

  if (retrievalStatus === "UNAVAILABLE") {
    alertCategory =
      evidence.length > 0 || matchingAllergies.length > 0
        ? "MEMORY_UNAVAILABLE_WITH_STRUCTURED"
        : "MEMORY_UNAVAILABLE";
    summary =
      evidence.length > 0 || matchingAllergies.length > 0
        ? `Memory service unavailable, but ${evidence.length} structured verified incident(s) and ${matchingAllergies.length} allergy record(s) were found for ${targetMed.genericName}.`
        : "Memory service unavailable; historical recall could not be completed. Absence of results does not indicate safety.";
  } else if (reflectOutcome.verified && reflectOutcome.summary) {
    alertCategory = "HISTORICAL_INCIDENT_FOUND";
    summary = reflectOutcome.summary;
  } else if (evidence.length > 0) {
    alertCategory = "HISTORICAL_INCIDENT_FOUND";
    const first = evidence[0];
    summary = `${evidence.length} verified historical record(s) found for ${targetMed.genericName} (latest: ${first.causalityStatus} ${first.incidentType} on ${first.occurredAt.slice(0, 10)}).`;
  } else if (matchingAllergies.length > 0) {
    alertCategory = "STRUCTURED_ALLERGY_FOUND";
    summary = `${matchingAllergies.length} structured allergy/intolerance record(s) found for ${identity.normalizedIngredient}.`;
  } else if (unverifiedStructured.length > 0) {
    alertCategory = "UNVERIFIED_CANDIDATE_FOUND";
    summary = `${unverifiedStructured.length} unverified record(s) exist for ${targetMed.genericName}; clinician review is required.`;
  }

  const recallLatencyMs = Date.now() - startedAtMs;

  const review = await MedicationReview.create({
    hospitalId,
    patientId: patient.id,
    medicationId: targetMed.id,
    encounterId,
    clinicianId,
    reviewContext,
    retrievalStatus,
    alertCategory,
    summary,
    evidence,
    limitations,
    recallLatencyMs,
  });

  await recordAudit({
    hospitalId,
    actorId: clinicianId,
    action: "MEMORY_RECALLED",
    resourceType: "MEDICATION_REVIEW",
    resourceId: review.id,
    outcome: retrievalStatus === "UNAVAILABLE" ? "FAILURE" : "SUCCESS",
    metadata: {
      patientId: patient.id,
      medicationId: targetMed.id,
      retrievalStatus,
      evidenceCount: evidence.length,
    },
  });

  return {
    reviewId: review.id,
    patientId: patient.id,
    medicationId: targetMed.id,
    retrievalStatus,
    alertCategory,
    summary,
    evidence,
    allergies: matchingAllergies.map((a) => a.toJSON()),
    unverifiedCandidates: unverifiedStructured,
    limitations,
    disposition: review.disposition,
    recallLatencyMs,
    createdAt: review.createdAt,
  };
}
