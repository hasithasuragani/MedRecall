import { PatientContextOverview } from "../models/index.js";
import { recordAudit } from "./auditService.js";
import { assemblePatientContext } from "./patientContextService.js";

const pendingRefreshKeys = new Set();
const activeRefreshPromises = new Set();

export async function flushOverviewRefreshes() {
  await Promise.allSettled(Array.from(activeRefreshPromises));
}

/**
 * Generate or refresh a patient's authoritative longitudinal PatientContextOverview.
 * Combines structured MongoDB records with Hindsight recall status without failing when Hindsight is down.
 */
export async function generatePatientContextOverview({
  hospitalId,
  patientId,
  triggeredBy = "SYSTEM",
  hindsightGateway = null,
}) {
  const ctx = await assemblePatientContext({ hospitalId, patientId });
  if (ctx.notFound || ctx.forbiddenTenant) {
    return ctx;
  }

  let hindsightStatus = "UNAVAILABLE";
  let hindsightItems = [];
  if (hindsightGateway && typeof hindsightGateway.recallPatient === "function") {
    const recallRes = await hindsightGateway
      .recallPatient(hospitalId, patientId, {
        query: "verified allergies prescriptions adverse reactions interventions outcomes",
        activeIngredient: "",
        limit: 12,
      })
      .catch(() => ({ memoryStatus: "UNAVAILABLE", items: [] }));
    hindsightStatus = recallRes.memoryStatus || "UNAVAILABLE";
    hindsightItems = recallRes.items || [];
  }

  const evidenceSources = [
    {
      source: "VERIFIED_PATIENT_HISTORY",
      label: "Authoritative MongoDB clinical records",
      count:
        ctx.verifiedAllergies.length +
        ctx.allPrescriptions.length +
        ctx.verifiedIncidents.length,
    },
    {
      source: "PATIENT_REPORTED_UNVERIFIED",
      label: "Patient-reported experiences awaiting clinician verification",
      count: ctx.pendingPatientReports.length,
    },
    {
      source: "CLINICIAN_REVIEWED_DOCUMENT",
      label: "Clinician-approved document extractions",
      count: ctx.approvedDocuments.length,
    },
    {
      source: "HINDSIGHT_PATIENT_MEMORY",
      label: `Patient-isolated Hindsight bank (${hindsightStatus})`,
      status: hindsightStatus,
      count: hindsightItems.length,
    },
  ];

  const isPartial =
    hindsightStatus === "UNAVAILABLE" ||
    ctx.demographics.ageYears === null ||
    ctx.allergies.length === 0;

  const overviewJson = {
    profileSummary: {
      patientId: ctx.patient.id,
      patientCode: ctx.demographics.patientCode,
      displayName: ctx.demographics.displayName,
      ageYears: ctx.demographics.ageYears,
      gender: ctx.demographics.gender,
      dateOfBirth: ctx.demographics.dateOfBirth,
    },
    recordedConditions: ctx.conditions,
    medicalHistorySummary: ctx.medicalHistorySummary,
    allergies: ctx.allergies.map((a) => ({
      id: a.id,
      normalizedIngredient: a.normalizedIngredient,
      reactionDescription: a.reactionDescription,
      severity: a.severity,
      verificationStatus: a.verificationStatus,
      authorityTier: a.authorityTier,
      recordedAt: a.recordedAt,
    })),
    activeMedications: ctx.activePrescriptions.map((rx) => ({
      id: rx.id,
      medicationId: rx.medicationId,
      medicationName: rx.medication?.genericName || "Medication",
      normalizedIngredient: rx.medication?.normalizedIngredient || null,
      dose: `${rx.doseValue} ${rx.doseUnit} ${rx.frequency}`,
      route: rx.route,
      status: rx.status,
      startAt: rx.startAt,
    })),
    previousMedications: ctx.previousPrescriptions.slice(0, 12).map((rx) => ({
      id: rx.id,
      medicationId: rx.medicationId,
      medicationName: rx.medication?.genericName || "Medication",
      normalizedIngredient: rx.medication?.normalizedIngredient || null,
      status: rx.status,
      discontinuationReason: rx.discontinuationReason || null,
      startAt: rx.startAt,
      endAt: rx.endAt,
    })),
    verifiedAdverseExperiences: ctx.verifiedIncidents.slice(0, 15).map((inc) => ({
      id: inc.id,
      medicationName: inc.medication?.genericName || "Unspecified",
      normalizedIngredient: inc.medication?.normalizedIngredient || null,
      incidentType: inc.incidentType,
      severity: inc.severity,
      causalityStatus: inc.causalityStatus,
      verificationStatus: inc.verificationStatus,
      authorityTier: inc.authorityTier,
      description: inc.description,
      interventionsCount: inc.interventions?.length || 0,
      latestOutcome: inc.outcomes?.length
        ? inc.outcomes[inc.outcomes.length - 1].outcomeStatus
        : "NOT_DOCUMENTED",
      occurredAt: inc.occurredAt || inc.createdAt,
    })),
    pendingUnverifiedExperiences: ctx.pendingPatientReports.map((inc) => ({
      id: inc.id,
      medicationName: inc.medication?.genericName || "Unspecified",
      incidentType: inc.incidentType,
      severity: inc.severity,
      description: inc.description,
      verificationStatus: inc.verificationStatus,
      reportedSource: inc.reportedSource,
      occurredAt: inc.occurredAt || inc.createdAt,
    })),
    importantInterventions: ctx.verifiedIncidents
      .flatMap((inc) =>
        (inc.interventions || []).map((iv) => ({
          id: iv.id,
          incidentId: inc.id,
          interventionType: iv.interventionType,
          description: iv.description,
          alternativeMedication: iv.alternativeMedication?.genericName || null,
          performedAt: iv.performedAt,
        }))
      )
      .slice(0, 12),
    recordedOutcomes: ctx.verifiedIncidents
      .flatMap((inc) =>
        (inc.outcomes || []).map((o) => ({
          id: o.id,
          incidentId: inc.id,
          outcomeStatus: o.outcomeStatus,
          description: o.description,
          verificationStatus: o.verificationStatus,
          observedAt: o.observedAt,
        }))
      )
      .slice(0, 12),
    hindsightMemory: {
      status: hindsightStatus,
      recalledCount: hindsightItems.length,
      excerpts: hindsightItems.slice(0, 5).map((item) => ({
        documentId: item.documentId || null,
        snippet: String(item.text || "").slice(0, 240),
      })),
    },
    missingInformation: ctx.missingInformation,
    evidenceSources,
  };

  const existing = await PatientContextOverview.findOne({ hospitalId, patientId });
  const nextVersion = existing ? existing.contextVersion + 1 : 1;
  const now = new Date();

  const saved = await PatientContextOverview.findOneAndUpdate(
    { hospitalId, patientId },
    {
      $set: {
        status: isPartial ? "PARTIAL" : "READY",
        stale: false,
        staleReason: null,
        triggeredBy,
        contextVersion: nextVersion,
        overviewJson,
        hindsightStatus,
        missingInformation: ctx.missingInformation,
        evidenceSources,
        lastGeneratedAt: now,
        updatedAt: now,
      },
    },
    { upsert: true, new: true }
  );

  return { overview: saved.toJSON(), context: ctx };
}

export async function markPatientOverviewStale({ hospitalId, patientId, reason }) {
  await PatientContextOverview.updateOne(
    { hospitalId, patientId },
    { $set: { stale: true, staleReason: reason, status: "STALE", updatedAt: new Date() } }
  ).catch(() => {});
}

/**
 * Mark stale immediately and refresh asynchronously in the background without blocking writes.
 */
export function schedulePatientOverviewRefresh({
  hospitalId,
  patientId,
  triggeredBy = "CLINICAL_UPDATE",
  hindsightGateway = null,
}) {
  if (!hospitalId || !patientId) return;
  const key = `${hospitalId}:${patientId}`;
  markPatientOverviewStale({ hospitalId, patientId, reason: triggeredBy }).catch(() => {});

  if (pendingRefreshKeys.has(key)) return;
  pendingRefreshKeys.add(key);

  const timer = setImmediate(() => {
    const p = generatePatientContextOverview({
      hospitalId,
      patientId,
      triggeredBy,
      hindsightGateway,
    })
      .catch(() => {})
      .finally(() => {
        pendingRefreshKeys.delete(key);
        activeRefreshPromises.delete(p);
      });
    activeRefreshPromises.add(p);
  });
  if (typeof timer.unref === "function") timer.unref();
}

export async function getOrGeneratePatientOverview({
  hospitalId,
  patientId,
  actorId = null,
  hindsightGateway = null,
  forceRefresh = false,
}) {
  const existing = await PatientContextOverview.findOne({ hospitalId, patientId });
  if (existing && !existing.stale && !forceRefresh) {
    return { overview: existing.toJSON(), refreshed: false };
  }

  const res = await generatePatientContextOverview({
    hospitalId,
    patientId,
    triggeredBy: forceRefresh ? "CLINICIAN_REFRESH" : existing ? "STALE_AUTO_REFRESH" : "ON_DEMAND",
    hindsightGateway,
  });
  if (res.notFound || res.forbiddenTenant) return res;

  if (actorId) {
    await recordAudit({
      hospitalId,
      actorId,
      action: forceRefresh ? "PATIENT_OVERVIEW_REFRESHED" : "PATIENT_OVERVIEW_VIEWED",
      resourceType: "PATIENT",
      resourceId: patientId,
      outcome: "SUCCESS",
      metadata: {
        status: res.overview.status,
        contextVersion: res.overview.contextVersion,
      },
    });
  }

  return { overview: res.overview, refreshed: true };
}
