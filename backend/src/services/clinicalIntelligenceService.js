import { env } from "../config/env.js";
import { Medication, MedicationIncident, MedicationReview, PatientAllergy, Prescription } from "../models/index.js";
import { recordAudit } from "./auditService.js";
import { retrieveGeneralMedicalKnowledge } from "./knowledge/knowledgeService.js";
import {
  normalizeMedicationName,
  resolveMedicationIdentity,
  splitIngredientTokens,
} from "./medNormalizer.js";
import { assemblePatientContext } from "./patientContextService.js";
import { redactPhiText } from "./phiRedactor.js";

function extractSourceRecordId(ref) {
  if (typeof ref === "string") {
    return ref.replace(/^(allergy_|rx_)/, "").split("_v")[0];
  }
  const candidate =
    ref?.metadata?.source_incident_id ||
    ref?.metadata?.source_allergy_id ||
    ref?.metadata?.source_prescription_id ||
    ref?.metadata?.source_document_id ||
    ref?.document_id ||
    ref?.id ||
    "";
  return String(candidate).replace(/^(allergy_|rx_)/, "").split("_v")[0];
}

function verifyReflectClaims(reflectRes, verifiedIncidents, { allergies = [], prescriptions = [] } = {}) {
  if (!reflectRes || reflectRes.status !== "ok" || !reflectRes.summary) {
    return { verified: false, summary: null, omittedUnsupported: false };
  }

  const verifiedIds = new Set([
    ...verifiedIncidents.map((i) => i.id),
    ...allergies.filter((a) => ["VERIFIED", "CORRECTED"].includes(a.verificationStatus)).map((a) => a.id),
    ...prescriptions.map((r) => r.id),
  ]);

  const rawBasedOn = reflectRes.basedOn || [];
  // Consolidated Hindsight 'observation' facts have no document_id/metadata; validate all source-backed facts
  const sourceGroundedRefs = rawBasedOn.filter((ref) => {
    if (typeof ref === "string") return true;
    if (ref?.type === "observation" && !ref?.document_id && !ref?.metadata) {
      return false;
    }
    return true;
  });

  const citedIds = sourceGroundedRefs.map(extractSourceRecordId).filter(Boolean);

  if (citedIds.length === 0) {
    return {
      verified: false,
      summary: null,
      omittedUnsupported: rawBasedOn.length > 0,
    };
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

const DEFAULT_LIMITATIONS = [
  "A suspected or probable reaction does not establish causality.",
  "Historical or external labeling evidence does not prescribe treatment or replace clinician judgement.",
  "Spontaneous FAERS reports do not establish causality and cannot be used to estimate the incidence or probability of an adverse reaction.",
];

const UNSAFE_SYNTHESIS_REGEX = [
  /\bdefinitely\s+(?:unsafe|safe|caused|contraindicated)\b/i,
  /\bprescribe\s+this\s+alternative\b/i,
  /\b\d{1,3}%\s*(?:chance|probability|risk|safe|safety|confidence)\b/i,
];

function hydrateIncidentEvidence(incidents) {
  return incidents.map((inc) => {
    const ivs = inc.interventions || [];
    const outs = inc.outcomes || [];
    const latestIv = ivs[ivs.length - 1];
    const latestOut = outs[outs.length - 1];

    return {
      sourceIncidentId: inc.id,
      sourceDocumentId: inc.sourceDocumentId || null,
      medication: inc.medication
        ? `${inc.medication.genericName} (${inc.medication.normalizedIngredient})`
        : "Unspecified",
      incidentType: inc.incidentType,
      description: inc.description,
      severity: inc.severity,
      causalityStatus: inc.causalityStatus,
      verificationStatus: inc.verificationStatus,
      reportedSource: inc.reportedSource || "CLINICIAN",
      authorityTier: inc.authorityTier,
      intervention: latestIv
        ? `${latestIv.interventionType}: ${latestIv.description}`
        : "No intervention recorded",
      outcome: latestOut
        ? `${latestOut.outcomeStatus}: ${latestOut.description}`
        : "NOT_DOCUMENTED",
      occurredAt: new Date(inc.occurredAt || inc.createdAt).toISOString(),
    };
  });
}

function buildMissingInfoList(patientContext, knowledge, targetMedication, verifiedEvidenceIncidents) {
  const gaps = [...(patientContext.missingInformation || [])];

  if (verifiedEvidenceIncidents.some((i) => !i.outcomes || i.outcomes.length === 0)) {
    const hasAlready = gaps.some((g) => g.field === "followUpOutcomes");
    if (!hasAlready) {
      gaps.push({
        field: "followUpOutcomes",
        message: "At least one relevant verified incident lacks a documented follow-up outcome.",
      });
    }
  }

  const ps = knowledge?.providerStatuses || {};
  if (ps.openfdaLabel?.status === "KNOWLEDGE_UNAVAILABLE") {
    gaps.push({
      field: "officialLabeling",
      message: `Official FDA labeling for ${targetMedication.genericName} could not be retrieved (${ps.openfdaLabel.errorDetail || "service unavailable"}).`,
    });
  }
  if (ps.rxnorm?.status === "KNOWLEDGE_UNAVAILABLE") {
    gaps.push({
      field: "rxnorm",
      message: "RxNorm concept lookup unavailable; falling back to local ingredient tokenization.",
    });
  }
  if (ps.openfdaFaers?.status === "KNOWLEDGE_UNAVAILABLE") {
    gaps.push({
      field: "faers",
      message: "OpenFDA FAERS public adverse-event service unavailable.",
    });
  }
  if (ps.drugInteractions?.status === "NOT_CONFIGURED") {
    gaps.push({
      field: "drugInteractions",
      message:
        "External structured drug-interaction database is not configured (NIH RxNav DDI retired). Only retrieved FDA label interaction text was scanned.",
    });
  }

  return gaps;
}

/**
 * Validate optional LLM synthesis strictly against retrieved Source A & Source B findings.
 * Rejects unsupported claims, ungrounded citations, invented probabilities, or causal language.
 */
export function validateGroundedSynthesis(synthesisRes, { allowedRecordIds, hasConfirmedSource }) {
  if (!synthesisRes || !synthesisRes.summary) {
    return { accepted: false, summary: null, rejectionReason: "empty_response" };
  }
  const text = String(synthesisRes.summary).trim();
  for (const rx of UNSAFE_SYNTHESIS_REGEX) {
    if (rx.test(text)) {
      return { accepted: false, summary: null, rejectionReason: "unsafe_clinical_claim" };
    }
  }
  if (!hasConfirmedSource && /\bconfirmed\b/i.test(text)) {
    return { accepted: false, summary: null, rejectionReason: "unsupported_confirmed_causality" };
  }
  const citedIds = Array.isArray(synthesisRes.citedSourceIds)
    ? synthesisRes.citedSourceIds.map((id) => String(id).trim()).filter(Boolean)
    : [];
  if (citedIds.length === 0) {
    return { accepted: false, summary: null, rejectionReason: "missing_source_citations" };
  }
  const allValid = citedIds.every((id) => allowedRecordIds.has(id));
  if (!allValid) {
    return { accepted: false, summary: null, rejectionReason: "ungrounded_source_citation" };
  }
  return { accepted: true, summary: text, citedSourceIds: citedIds, rejectionReason: null };
}

async function tryGroundedSynthesis({
  patientContext,
  targetMedication,
  normalizedIdentity,
  findings,
  knowledge,
  hasConfirmedSource,
  llmSynthesizer = null,
}) {
  const allowedIds = new Set(
    findings.map((f) => f.sourceRecordId).filter(Boolean).map(String)
  );
  if (allowedIds.size === 0) {
    return { used: false, summary: null, rejected: false };
  }

  const safePayload = {
    medication: `${targetMedication.genericName} (${normalizedIdentity.normalizedIngredient})`,
    patientAgeYears: patientContext.demographics.ageYears,
    findings: findings.slice(0, 12).map((f) => ({
      sourceRecordId: f.sourceRecordId,
      evidenceSource: f.evidenceSource,
      title: f.title,
      explanation: redactPhiText(f.explanation, patientContext.patient).slice(0, 320),
    })),
    faersLimitation: knowledge?.faers?.limitation || null,
  };

  if (typeof llmSynthesizer === "function") {
    const customRes = await llmSynthesizer(safePayload).catch(() => null);
    const checked = validateGroundedSynthesis(customRes, {
      allowedRecordIds: allowedIds,
      hasConfirmedSource,
    });
    return checked.accepted
      ? { used: true, summary: checked.summary, rejected: false }
      : { used: false, summary: null, rejected: customRes !== null };
  }

  if (!env.llmApiKey || !env.llmApiBaseUrl) {
    return { used: false, summary: null, rejected: false };
  }

  try {
    const resp = await fetch(`${env.llmApiBaseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.llmApiKey}`,
      },
      body: JSON.stringify({
        model: env.llmModel || "gpt-4o-mini",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Summarize retrieved clinical medication findings strictly as JSON {"summary": string, "citedSourceIds": string[]}. Use non-causal decision-support phrasing only. Never invent drugs, interactions, percentages, or citations not present in cited inputs.',
          },
          {
            role: "user",
            content: JSON.stringify(safePayload),
          },
        ],
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) return { used: false, summary: null, rejected: false };
    const data = await resp.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (!raw) return { used: false, summary: null, rejected: false };
    const parsed = JSON.parse(raw);
    const checked = validateGroundedSynthesis(parsed, {
      allowedRecordIds: allowedIds,
      hasConfirmedSource,
    });
    return checked.accepted
      ? { used: true, summary: checked.summary, rejected: false }
      : { used: false, summary: null, rejected: true };
  } catch {
    return { used: false, summary: null, rejected: false };
  }
}

/**
 * Dual-Source Clinical Intelligence Pipeline (Phase 4 & Phase 6):
 * Combines Source A (Patient longitudinal context + Hindsight) with Source B (RxNorm, DailyMed, OpenFDA, FAERS, DDIs)
 * while maintaining strict evidence provenance, non-causation wording, and clinician authority.
 */
export async function runClinicalIntelligenceReview({
  hospitalId,
  patientId,
  medicationId,
  encounterId = null,
  clinicianId,
  reviewContext = "",
  hindsightGateway,
  fetchFn = globalThis.fetch,
  allowExternalKnowledge = env.externalKnowledgeEnabled,
  forceRefreshKnowledge = false,
  llmSynthesizer = null,
}) {
  const startedAtMs = Date.now();

  const [patientContext, targetMed] = await Promise.all([
    assemblePatientContext({ hospitalId, patientId }),
    Medication.findById(medicationId),
  ]);

  if (patientContext.notFound) return { notFound: "PATIENT" };
  if (patientContext.forbiddenTenant) {
    return {
      forbiddenTenant: patientContext.forbiddenTenant,
      resourceType: "PATIENT",
      resourceId: patientContext.resourceId,
    };
  }
  if (!targetMed) return { notFound: "MEDICATION" };

  // Step 1: Normalize medication + resolve multi-ingredient / RxNorm concepts
  const identity = await resolveMedicationIdentity(
    targetMed.normalizedIngredient || targetMed.genericName,
    {
      useRxNorm: allowExternalKnowledge,
      fetchFn,
      allowExternal: allowExternalKnowledge,
      forceRefresh: forceRefreshKnowledge,
    }
  );
  const targetTokens = new Set(
    [
      targetMed.normalizedIngredient,
      ...splitIngredientTokens(targetMed.normalizedIngredient || targetMed.genericName),
      ...(identity.ingredients || []),
    ]
      .filter(Boolean)
      .map((s) => s.toLowerCase())
  );

  // Step 2 & Step 4 in parallel: Hindsight patient recall + General medical knowledge retrieval
  const [recallRes, knowledge] = await Promise.all([
    hindsightGateway.recallPatient(hospitalId, patientId, {
      query: `${targetMed.genericName} ${Array.from(targetTokens).join(" ")} ${reviewContext}`.trim(),
      activeIngredient: identity.normalizedIngredient,
      limit: 10,
    }),
    retrieveGeneralMedicalKnowledge({
      targetMedication: targetMed,
      normalizedIdentity: identity,
      activePrescriptions: patientContext.activePrescriptions,
      fetchFn,
      allowExternal: allowExternalKnowledge,
      forceRefresh: forceRefreshKnowledge,
    }),
  ]);

  // Step 3: Verify Hindsight memory references strictly against authoritative MongoDB records
  const incidentCandidateIds = [];
  const allergyCandidateIds = [];
  const rxCandidateIds = [];

  for (const item of recallRes.items || []) {
    const entityType = item.metadata?.entity_type;
    const docId = String(item.documentId || "");
    if (entityType === "ALLERGY" || docId.startsWith("allergy_")) {
      const id = String(item.metadata?.source_allergy_id || docId.replace(/^allergy_/, "")).split("_v")[0];
      if (id && !allergyCandidateIds.includes(id)) allergyCandidateIds.push(id);
    } else if (entityType === "PRESCRIPTION" || docId.startsWith("rx_")) {
      const id = String(item.metadata?.source_prescription_id || docId.replace(/^rx_/, "")).split("_v")[0];
      if (id && !rxCandidateIds.includes(id)) rxCandidateIds.push(id);
    } else {
      const rawId = item.metadata?.source_incident_id || item.documentId;
      if (rawId) {
        const id = String(rawId).split("_v")[0];
        if (id && !incidentCandidateIds.includes(id)) incidentCandidateIds.push(id);
      }
    }
  }

  const [foundMemIncidents, foundMemAllergies, foundMemRx] = await Promise.all([
    incidentCandidateIds.length
      ? MedicationIncident.find({
          _id: { $in: incidentCandidateIds },
          hospitalId,
          patientId,
          verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
          deletedAt: null,
        })
      : [],
    allergyCandidateIds.length
      ? PatientAllergy.find({
          _id: { $in: allergyCandidateIds },
          hospitalId,
          patientId,
          verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
        })
      : [],
    rxCandidateIds.length
      ? Prescription.find({ _id: { $in: rxCandidateIds }, hospitalId, patientId })
      : [],
  ]);

  const foundIncIds = new Set(foundMemIncidents.map((i) => i.id));
  const foundAllergyIds = new Set(foundMemAllergies.map((a) => a.id));
  const foundRxIds = new Set(foundMemRx.map((r) => r.id));
  const unresolvedCount =
    incidentCandidateIds.filter((id) => !foundIncIds.has(id)).length +
    allergyCandidateIds.filter((id) => !foundAllergyIds.has(id)).length +
    rxCandidateIds.filter((id) => !foundRxIds.has(id)).length;

  // Step 5: Deterministic safety checks across Source A (allergies, incidents, pending, active Rx)
  const matchingAllergies = patientContext.allergies.filter((allergy) => {
    const allergyTokens = splitIngredientTokens(allergy.normalizedIngredient);
    return allergyTokens.some((tok) => targetTokens.has(tok));
  });

  const matchingIncidents = [
    ...patientContext.verifiedIncidents,
    ...patientContext.pendingPatientReports,
    ...patientContext.pendingOtherIncidents,
  ].filter((inc) => {
    if (inc.medicationId && identity.matchedCatalogIds.includes(inc.medicationId)) return true;
    if (inc.medicationId && inc.medicationId === targetMed.id) return true;
    const incTokens = inc.medication?.normalizedIngredient
      ? splitIngredientTokens(inc.medication.normalizedIngredient)
      : [];
    if (incTokens.some((t) => targetTokens.has(t))) return true;
    // Match reported medication string or brand name when medicationId was null
    const rawDesc = String(inc.description || "");
    const reportedMatch = rawDesc.match(/\[Reported medication:\s*([^\]]+)\]/i);
    if (reportedMatch?.[1]) {
      const normalizedReported = normalizeMedicationName(reportedMatch[1]);
      if (splitIngredientTokens(normalizedReported).some((t) => targetTokens.has(t))) {
        return true;
      }
    }
    const descLower = rawDesc.toLowerCase();
    if (targetMed.brandName && descLower.includes(targetMed.brandName.toLowerCase())) {
      return true;
    }
    return Array.from(targetTokens).some((t) => t.length >= 4 && descLower.includes(t));
  });

  const verifiedIdsInContext = new Map(patientContext.verifiedIncidents.map((i) => [i.id, i]));
  for (const memInc of foundMemIncidents) {
    if (!verifiedIdsInContext.has(memInc.id)) {
      verifiedIdsInContext.set(memInc.id, {
        ...memInc.toJSON(),
        medication: targetMed.toJSON(),
        interventions: [],
        outcomes: [],
        authorityTier: "HINDSIGHT_PATIENT_MEMORY",
      });
    }
  }

  const relevantVerifiedIncidents = matchingIncidents.filter((i) =>
    ["VERIFIED", "CORRECTED"].includes(i.verificationStatus)
  );
  const relevantUnverifiedIncidents = matchingIncidents.filter((i) =>
    ["DRAFT", "PENDING_REVIEW"].includes(i.verificationStatus)
  );

  // Dedupe with memory incidents
  const mergedVerifiedMap = new Map();
  for (const inc of relevantVerifiedIncidents) mergedVerifiedMap.set(inc.id, inc);
  for (const inc of foundMemIncidents) {
    if (!mergedVerifiedMap.has(inc.id)) {
      mergedVerifiedMap.set(inc.id, verifiedIdsInContext.get(inc.id));
    }
  }
  const verifiedEvidenceIncidents = Array.from(mergedVerifiedMap.values());

  // Optional Hindsight Reflect check
  let reflectOutcome = { verified: false, summary: null, omittedUnsupported: false };
  if (
    recallRes.memoryStatus === "SUCCESS" &&
    (verifiedEvidenceIncidents.length > 0 || matchingAllergies.some((a) => ["VERIFIED", "CORRECTED"].includes(a.verificationStatus))) &&
    typeof hindsightGateway.reflectPatient === "function"
  ) {
    const reflectRes = await hindsightGateway.reflectPatient(hospitalId, patientId, {
      query: `Summarize verified medication experiences and allergies for ${identity.normalizedIngredient}. Use cautious clinical decision-support phrasing; never state 'confirmed' causality unless CAUSALITY_STATUS is CONFIRMED.`,
    });
    reflectOutcome = verifyReflectClaims(reflectRes, verifiedEvidenceIncidents, {
      allergies: matchingAllergies,
      prescriptions: patientContext.allPrescriptions || patientContext.activePrescriptions,
    });
  }

  const evidence = hydrateIncidentEvidence(verifiedEvidenceIncidents);
  const unverifiedStructured = hydrateIncidentEvidence(relevantUnverifiedIncidents);

  // Build structured Source A + Source B findings with granular provenance
  const nowIso = new Date().toISOString();
  const structuredFindings = [];

  for (const a of matchingAllergies) {
    const isVerified = ["VERIFIED", "CORRECTED"].includes(a.verificationStatus);
    structuredFindings.push({
      id: `finding_allergy_${a.id}`,
      category: "ALLERGY",
      title: isVerified
        ? `Documented allergy to ${a.normalizedIngredient}`
        : `Unverified allergy report for ${a.normalizedIngredient}`,
      explanation: `${isVerified ? "A documented" : "An unverified"} allergy/intolerance (${a.severity}) was recorded: ${a.reactionDescription}.`,
      evidenceSource: isVerified ? "VERIFIED_PATIENT_HISTORY" : "PATIENT_REPORTED_UNVERIFIED",
      sourceRecordId: a.id,
      sourceUrl: `/patients/${patientId}?tab=allergies`,
      effectiveDate: a.recordedAt ? new Date(a.recordedAt).toISOString() : null,
      retrievalDate: nowIso,
      verificationStatus: a.verificationStatus,
      limitations: "Recorded reaction severity reflects documentation at entry and requires clinical confirmation for cross-reactivity.",
      clinicalReviewStatus: isVerified ? "VERIFIED" : "PENDING_REVIEW",
    });
  }

  for (const ev of evidence) {
    const evSource =
      ev.reportedSource === "DOCUMENT_EXTRACTED"
        ? "CLINICIAN_REVIEWED_DOCUMENT"
        : "VERIFIED_PATIENT_HISTORY";
    structuredFindings.push({
      id: `finding_inc_${ev.sourceIncidentId}`,
      category: "PREVIOUS_EXPERIENCE",
      title: `Verified ${ev.incidentType.toLowerCase().replace(/_/g, " ")} (${ev.causalityStatus})`,
      explanation: `${ev.medication}: ${ev.description}. Intervention: ${ev.intervention}. Outcome: ${ev.outcome}.`,
      evidenceSource: evSource,
      sourceRecordId: ev.sourceIncidentId,
      sourceUrl: `/patients/${patientId}?tab=reactions`,
      effectiveDate: ev.occurredAt,
      retrievalDate: nowIso,
      verificationStatus: ev.verificationStatus,
      limitations: "Suspected/probable events do not establish causality unless verified as confirmed.",
      clinicalReviewStatus: ev.verificationStatus,
    });
  }

  for (const cand of unverifiedStructured) {
    structuredFindings.push({
      id: `finding_pending_${cand.sourceIncidentId}`,
      category: "UNVERIFIED_REPORT",
      title: `Unverified ${cand.reportedSource === "PATIENT_REPORTED" ? "patient-reported" : "draft"} experience awaiting review`,
      explanation: `${cand.medication}: ${cand.description}. Needs clinician verification before entering trusted memory.`,
      evidenceSource:
        cand.reportedSource === "DOCUMENT_EXTRACTED"
          ? "CLINICIAN_REVIEWED_DOCUMENT"
          : "PATIENT_REPORTED_UNVERIFIED",
      sourceRecordId: cand.sourceIncidentId,
      sourceUrl: `/patients/${patientId}?tab=reactions`,
      effectiveDate: cand.occurredAt,
      retrievalDate: nowIso,
      verificationStatus: cand.verificationStatus,
      limitations: "Unverified report — must not be treated as confirmed clinical history.",
      clinicalReviewStatus: cand.verificationStatus,
    });
  }

  for (const ddi of knowledge.interactions.externalFindings) {
    structuredFindings.push({
      id: `finding_ddi_${ddi.interactingDrug || "ext"}`,
      category: "DRUG_INTERACTION",
      title: ddi.title,
      explanation: ddi.explanation,
      evidenceSource: "DRUG_INTERACTION_DATABASE",
      sourceRecordId: ddi.sourceRecordId,
      sourceUrl: ddi.sourceUrl,
      effectiveDate: ddi.effectiveDate,
      retrievalDate: knowledge.retrievedAt,
      verificationStatus: "EXTERNAL_REFERENCE",
      limitations: "Clinical relevance depends on dose, timing, and patient-specific monitoring.",
      clinicalReviewStatus: "ADVISORY",
    });
  }

  for (const lblDdi of knowledge.interactions.labelSectionFindings) {
    structuredFindings.push({
      id: `finding_label_ddi_${lblDdi.interactingPrescriptionId}`,
      category: "DRUG_INTERACTION",
      title: lblDdi.title,
      explanation: lblDdi.explanation,
      evidenceSource: "OFFICIAL_DRUG_LABELING",
      sourceRecordId: lblDdi.sourceRecordId,
      sourceUrl: lblDdi.sourceUrl,
      effectiveDate: lblDdi.effectiveDate,
      retrievalDate: knowledge.retrievedAt,
      verificationStatus: "OFFICIAL_LABEL",
      limitations: "Matched from official FDA labeling drug_interactions section; interpret with concurrent prescription context.",
      clinicalReviewStatus: "ADVISORY",
    });
  }

  const primaryLabel = knowledge.labeling.openFdaLabels[0];
  if (primaryLabel?.boxedWarning || primaryLabel?.contraindications || primaryLabel?.warningsAndPrecautions) {
    if (primaryLabel.boxedWarning) {
      structuredFindings.push({
        id: `finding_label_boxed_${primaryLabel.splSetId || "fda"}`,
        category: "LABEL_WARNING",
        title: `Official FDA Boxed Warning (${targetMed.genericName})`,
        explanation: `The official medication label includes a boxed warning: ${primaryLabel.boxedWarning}`,
        evidenceSource: "OFFICIAL_DRUG_LABELING",
        sourceRecordId: primaryLabel.splSetId,
        sourceUrl: primaryLabel.sourceUrl,
        effectiveDate: primaryLabel.effectiveDate,
        retrievalDate: knowledge.retrievedAt,
        verificationStatus: "OFFICIAL_LABEL",
        limitations: "General official medication labeling; requires clinician evaluation for this individual patient.",
        clinicalReviewStatus: "ADVISORY",
      });
    }
    if (primaryLabel.contraindications) {
      structuredFindings.push({
        id: `finding_label_contra_${primaryLabel.splSetId || "fda"}`,
        category: "CONTRAINDICATION_LABEL",
        title: `Official medication label contraindications (${targetMed.genericName})`,
        explanation: `The official medication label lists contraindications: ${primaryLabel.contraindications}`,
        evidenceSource: "OFFICIAL_DRUG_LABELING",
        sourceRecordId: primaryLabel.splSetId,
        sourceUrl: primaryLabel.sourceUrl,
        effectiveDate: primaryLabel.effectiveDate,
        retrievalDate: knowledge.retrievedAt,
        verificationStatus: "OFFICIAL_LABEL",
        limitations: "Label contraindications must be verified against the patient's confirmed history.",
        clinicalReviewStatus: "ADVISORY",
      });
    }
  }

  if (knowledge.faers.status === "AVAILABLE" && knowledge.faers.topReportedReactions.length > 0) {
    const topTerms = knowledge.faers.topReportedReactions
      .slice(0, 5)
      .map((r) => `${r.reactionTerm} (${r.spontaneousReportCount} reports)`)
      .join(", ");
    structuredFindings.push({
      id: `finding_faers_${identity.normalizedIngredient}`,
      category: "PUBLIC_SAFETY_SIGNAL",
      title: `Public OpenFDA FAERS spontaneous reaction reports (${targetMed.genericName})`,
      explanation: `Top spontaneously reported terms: ${topTerms}.`,
      evidenceSource: "PUBLIC_ADVERSE_EVENT_REPORT",
      sourceRecordId: `faers:${identity.normalizedIngredient}`,
      sourceUrl: knowledge.faers.sourceUrl,
      effectiveDate: knowledge.faers.metaLastUpdated,
      retrievalDate: knowledge.retrievedAt,
      verificationStatus: "SPONTANEOUS_REPORT",
      limitations: knowledge.faers.limitation,
      clinicalReviewStatus: "ADVISORY",
    });
  }

  if (knowledge.sider.status === "AVAILABLE" && knowledge.sider.findings.length > 0) {
    structuredFindings.push({
      id: `finding_sider_${identity.normalizedIngredient}`,
      category: "RESEARCH_EVIDENCE",
      title: `SIDER 4.1 literature-mined adverse effects (${targetMed.genericName})`,
      explanation: `Supplementary research dataset lists: ${knowledge.sider.findings
        .slice(0, 6)
        .map((f) => f.sideEffectTerm)
        .join(", ")}.`,
      evidenceSource: "PUBLISHED_RESEARCH",
      sourceRecordId: `sider:${identity.normalizedIngredient}`,
      sourceUrl: "http://sideeffects.embl.de/",
      effectiveDate: "2015-10",
      retrievalDate: knowledge.retrievedAt,
      verificationStatus: "RESEARCH_DATASET",
      limitations: "SIDER 4.1 was released in 2015 under CC-BY-NC-SA 4.0 and is supplementary reference data only.",
      clinicalReviewStatus: "ADVISORY",
    });
  }

  // Step 6: Missing information & limitations
  const missingInformation = buildMissingInfoList(
    patientContext,
    knowledge,
    targetMed,
    verifiedEvidenceIncidents
  );
  const limitations = [...DEFAULT_LIMITATIONS];

  // Determine retrievalStatus honoring UNAVAILABLE vs PARTIAL vs SUCCESS vs EMPTY
  const hasAnyUnavailableKnowledge =
    allowExternalKnowledge &&
    Object.values(knowledge.providerStatuses || {}).some(
      (s) => s.status === "KNOWLEDGE_UNAVAILABLE"
    );
  let retrievalStatus = "EMPTY";
  if (recallRes.memoryStatus === "UNAVAILABLE") {
    retrievalStatus = "UNAVAILABLE";
    limitations.unshift(
      "Hindsight memory service unavailable; historical recall could not be completed. Showing available structured MongoDB and external reference records."
    );
  } else if (
    unresolvedCount > 0 ||
    reflectOutcome.omittedUnsupported ||
    hasAnyUnavailableKnowledge
  ) {
    retrievalStatus = "PARTIAL";
    limitations.unshift(
      "Some Hindsight memory references or external knowledge providers could not be checked or verified; do not treat this as exhaustive history."
    );
  } else if (
    evidence.length > 0 ||
    unverifiedStructured.length > 0 ||
    matchingAllergies.length > 0 ||
    structuredFindings.length > 0
  ) {
    retrievalStatus = "SUCCESS";
  }

  // Step 7 & 8: Grounded synthesis (with strict rejection of unsupported claims)
  const hasConfirmedSource = verifiedEvidenceIncidents.some((i) => i.causalityStatus === "CONFIRMED");
  const llmSynthesis = await tryGroundedSynthesis({
    patientContext,
    targetMedication: targetMed,
    normalizedIdentity: identity,
    findings: structuredFindings,
    knowledge,
    hasConfirmedSource,
    llmSynthesizer,
  });

  if (llmSynthesis.rejected) {
    limitations.unshift(
      "Optional AI synthesis output failed claim-to-source verification and was omitted."
    );
  }

  // Compose careful clinical decision-support summary
  let alertCategory = "NO_RELEVANT_HISTORY";
  let summary = "No relevant patient reaction history was identified in available records; general medical evidence and limitations remain below.";

  if (retrievalStatus === "UNAVAILABLE") {
    alertCategory =
      evidence.length > 0 || matchingAllergies.length > 0
        ? "MEMORY_UNAVAILABLE_WITH_STRUCTURED"
        : "MEMORY_UNAVAILABLE";
    summary =
      evidence.length > 0 || matchingAllergies.length > 0
        ? `Memory service unavailable, but ${evidence.length} verified incident(s) and ${matchingAllergies.length} allergy record(s) were found for ${targetMed.genericName}.`
        : "Memory service unavailable; historical recall could not be completed. Absence of results does not indicate safety.";
  } else if (llmSynthesis.used && llmSynthesis.summary) {
    alertCategory =
      evidence.length > 0
        ? "HISTORICAL_INCIDENT_FOUND"
        : matchingAllergies.length > 0
          ? "STRUCTURED_ALLERGY_FOUND"
          : "DUAL_SOURCE_EVIDENCE_FOUND";
    summary = llmSynthesis.summary;
  } else if (reflectOutcome.verified && reflectOutcome.summary) {
    alertCategory = "HISTORICAL_INCIDENT_FOUND";
    summary = reflectOutcome.summary;
  } else if (evidence.length > 0) {
    alertCategory = "HISTORICAL_INCIDENT_FOUND";
    const first = evidence[0];
    summary = `${evidence.length} verified historical record(s) matched ${targetMed.genericName} (latest: ${first.causalityStatus} ${first.incidentType} on ${first.occurredAt.slice(0, 10)}).`;
  } else if (matchingAllergies.length > 0) {
    alertCategory = "STRUCTURED_ALLERGY_FOUND";
    summary = `${matchingAllergies.length} recorded allergy/intolerance match(es) identified for ${Array.from(targetTokens).join(", ")}.`;
  } else if (unverifiedStructured.length > 0) {
    alertCategory = "UNVERIFIED_CANDIDATE_FOUND";
    summary = `${unverifiedStructured.length} unverified record(s) awaiting clinician review match ${targetMed.genericName}.`;
  } else if (knowledge.interactions.labelSectionFindings.length > 0 || knowledge.interactions.externalFindings.length > 0) {
    alertCategory = "INTERACTION_NOTICE_FOUND";
    summary = `Potential interaction notice(s) found against ${patientContext.activePrescriptions.length} active prescription(s); clinician interpretation required.`;
  }

  // Construct Phase 6 12-section Intelligence Report
  const evidenceSourcesSummary = Array.from(
    new Map(
      structuredFindings.map((f) => [
        `${f.evidenceSource}:${f.sourceRecordId || f.id}`,
        {
          evidenceSource: f.evidenceSource,
          sourceRecordId: f.sourceRecordId,
          sourceUrl: f.sourceUrl,
          effectiveDate: f.effectiveDate,
          retrievalDate: f.retrievalDate,
        },
      ])
    ).values()
  );

  const intelligenceReport = {
    medicationIdentification: {
      medicationId: targetMed.id,
      genericName: targetMed.genericName,
      brandName: targetMed.brandName,
      normalizedIngredient: identity.normalizedIngredient,
      ingredients: Array.from(targetTokens),
      rxCui: identity.rxCui || knowledge.normalization.rxCui || null,
      drugClasses: knowledge.normalization.drugClasses,
      isAmbiguous: Boolean(identity.isAmbiguous || knowledge.normalization.isAmbiguous),
      ambiguousMatches: knowledge.normalization.ambiguousMatches || [],
      lookupSource: identity.lookupSource,
    },
    patientSpecificHistory: {
      demographics: patientContext.demographics,
      recordedConditions: patientContext.conditions,
      activePrescriptionsCount: patientContext.activePrescriptions.length,
      activeMedications: patientContext.activePrescriptions.map((rx) => ({
        id: rx.id,
        genericName: rx.medication?.genericName || "Medication",
        normalizedIngredient: rx.medication?.normalizedIngredient || null,
        dose: `${rx.doseValue} ${rx.doseUnit} ${rx.frequency}`,
      })),
      hindsightMemoryStatus: recallRes.memoryStatus,
      verifiedMemoryMatches: {
        incidents: foundMemIncidents.length,
        allergies: foundMemAllergies.length,
        prescriptions: foundMemRx.length,
      },
    },
    allergyFindings: matchingAllergies.map((a) => ({
      id: a.id,
      normalizedIngredient: a.normalizedIngredient,
      reactionDescription: a.reactionDescription,
      severity: a.severity,
      verificationStatus: a.verificationStatus,
      authorityTier: a.authorityTier,
      evidenceSource: ["VERIFIED", "CORRECTED"].includes(a.verificationStatus)
        ? "VERIFIED_PATIENT_HISTORY"
        : "PATIENT_REPORTED_UNVERIFIED",
    })),
    drugInteractionFindings: {
      providerStatus: knowledge.interactions.structuredDdiStatus,
      providerNote: knowledge.interactions.structuredDdiNote,
      activeConcurrentPrescriptionsCount: knowledge.interactions.activeConcurrentCount,
      databaseInteractions: knowledge.interactions.externalFindings,
      labelSectionInteractions: knowledge.interactions.labelSectionFindings,
    },
    contraindicationsAndWarnings: {
      status: knowledge.labeling.status,
      labels: knowledge.labeling.openFdaLabels.map((l) => ({
        splSetId: l.splSetId,
        effectiveDate: l.effectiveDate,
        sourceUrl: l.sourceUrl,
        boxedWarning: l.boxedWarning,
        contraindications: l.contraindications,
        warningsAndPrecautions: l.warningsAndPrecautions,
        specificPopulations: l.specificPopulations,
      })),
      dailyMedEntries: knowledge.labeling.dailyMedEntries,
    },
    adverseEffectEvidence: {
      officialLabelReactions: knowledge.labeling.openFdaLabels
        .map((l) => ({
          splSetId: l.splSetId,
          adverseReactions: l.adverseReactions,
          sourceUrl: l.sourceUrl,
        }))
        .filter((x) => x.adverseReactions),
      faersSignals: knowledge.faers,
      siderEvaluation: knowledge.sider,
    },
    previousPatientExperiences: {
      verified: evidence,
      unverifiedAwaitingReview: unverifiedStructured,
    },
    missingInformation,
    evidenceSources: evidenceSourcesSummary,
    clinicalConsiderations: structuredFindings,
    dataAvailabilityAndLimitations: {
      hindsightStatus: recallRes.memoryStatus,
      knowledgeProviders: knowledge.providerStatuses,
      limitations,
    },
  };

  const recallLatencyMs = Date.now() - startedAtMs;

  const review = await MedicationReview.create({
    hospitalId,
    patientId,
    medicationId: targetMed.id,
    encounterId,
    clinicianId,
    reviewContext,
    retrievalStatus,
    alertCategory,
    summary,
    evidence,
    limitations,
    intelligenceReport,
    evidenceSources: evidenceSourcesSummary,
    missingInformation,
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
      patientId,
      medicationId: targetMed.id,
      retrievalStatus,
      evidenceCount: evidence.length,
      findingsCount: structuredFindings.length,
    },
  });

  return {
    reviewId: review.id,
    patientId,
    medicationId: targetMed.id,
    retrievalStatus,
    alertCategory,
    summary,
    evidence,
    allergies: matchingAllergies,
    unverifiedCandidates: unverifiedStructured,
    limitations,
    intelligence: intelligenceReport,
    disposition: review.disposition,
    recallLatencyMs,
    createdAt: review.createdAt,
  };
}
