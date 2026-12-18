import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { institutionalBankId, patientBankId } from "../integrations/hindsightClient.js";
import {
  Intervention,
  Medication,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  Outcome,
  Patient,
  PatientAllergy,
  Prescription,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { redactPhiText } from "../services/phiRedactor.js";

/**
 * Build minimal versioned patient memory content (no direct patient identifiers).
 */
export function buildPatientMemoryPayload({
  incident,
  medication,
  interventions,
  outcomes,
  patient = null,
}) {
  const medLabel = medication
    ? `${medication.genericName} (${medication.normalizedIngredient})`
    : "Unspecified medication";
  const ivSummary = interventions.length
    ? interventions
        .map(
          (iv) =>
            `${iv.interventionType}: ${redactPhiText(iv.description, patient)} (${new Date(iv.performedAt).toISOString()})`
        )
        .join("; ")
    : "None documented";
  const altMeds = interventions
    .filter((iv) => iv.alternativeMedicationId)
    .map((iv) => iv.alternativeMedicationId);
  const outcomeSummary = outcomes.length
    ? outcomes
        .map(
          (o) =>
            `${o.outcomeStatus}: ${redactPhiText(o.description, patient)} (${new Date(o.observedAt).toISOString()})`
        )
        .join("; ")
    : "NOT_DOCUMENTED";

  const eventDate = new Date(incident.occurredAt || incident.createdAt).toISOString();
  const docIds = incident.sourceDocumentId ? [incident.sourceDocumentId] : [];
  const safeDescription = redactPhiText(incident.description, patient);

  const content = [
    "MEMORY_SCHEMA_VERSION: 2",
    `TENANT_REF: ${incident.hospitalId}`,
    `SOURCE_INCIDENT_ID: ${incident.id}`,
    `SOURCE_ENCOUNTER_ID: ${incident.encounterId}`,
    `EVENT_DATE: ${eventDate}`,
    `MEDICATION_ID: ${incident.medicationId || "NONE"}`,
    `MEDICATION_LABEL: ${medLabel}`,
    `INCIDENT_TYPE: ${incident.incidentType}`,
    `DESCRIPTION: ${safeDescription}`,
    `SEVERITY: ${incident.severity}`,
    `CAUSALITY_STATUS: ${incident.causalityStatus}`,
    `INTERVENTIONS: ${ivSummary}`,
    `ALTERNATIVES: ${altMeds.length ? altMeds.join(", ") : "NONE"}`,
    `OUTCOMES: ${outcomeSummary}`,
    `VERIFICATION_STATUS: ${incident.verificationStatus}`,
    `SOURCE_DOCUMENT_IDS: ${docIds.length ? docIds.join(", ") : "NONE"}`,
    `RECORD_VERSION: ${incident.version}`,
  ].join("\n");

  return {
    documentId: `${incident.id}_v${incident.version}`,
    content,
    metadata: {
      schema_version: 1,
      tenant_id: incident.hospitalId,
      source_incident_id: incident.id,
      medication_id: incident.medicationId || "",
      normalized_ingredient: medication?.normalizedIngredient || "",
      incident_type: incident.incidentType,
      severity: incident.severity,
      causality_status: incident.causalityStatus,
      verification_status: incident.verificationStatus,
      record_version: String(incident.version),
      occurred_at: eventDate,
    },
  };
}

/**
 * Build strictly de-identified institutional payload (no patientId/encounterId/PHI).
 */
export function buildDeidentifiedInstitutionalPayload({
  incident,
  medication,
  interventions,
  outcomes,
}) {
  const occurred = new Date(incident.occurredAt || incident.createdAt);
  const yearMonth = `${occurred.getUTCFullYear()}-${String(occurred.getUTCMonth() + 1).padStart(2, "0")}`;
  const ivTypes = interventions.map((iv) => iv.interventionType).join(", ") || "NONE";
  const latestOutcome = outcomes.length ? outcomes[outcomes.length - 1].outcomeStatus : "NOT_DOCUMENTED";

  const content = [
    "INSTITUTIONAL_SIGNAL_SCHEMA_VERSION: 1",
    `TENANT_REF: ${incident.hospitalId}`,
    `PERIOD_MONTH: ${yearMonth}`,
    `NORMALIZED_INGREDIENT: ${medication?.normalizedIngredient || "unspecified"}`,
    `INCIDENT_TYPE: ${incident.incidentType}`,
    `SEVERITY: ${incident.severity}`,
    `CAUSALITY_STATUS: ${incident.causalityStatus}`,
    `INTERVENTION_TYPES: ${ivTypes}`,
    `LATEST_OUTCOME_STATUS: ${latestOutcome}`,
  ].join("\n");

  return {
    documentId: `inst_${incident.id}_v${incident.version}`,
    content,
    metadata: {
      schema_version: 1,
      scope: "INSTITUTION",
      tenant_id: incident.hospitalId,
      normalized_ingredient: medication?.normalizedIngredient || "",
      incident_type: incident.incidentType,
      severity: incident.severity,
      period_month: yearMonth,
    },
  };
}

export function buildPatientAllergyPayload({ allergy, medication = null, patient = null }) {
  const recordedAt = new Date(allergy.recordedAt || Date.now()).toISOString();
  const safeReaction = redactPhiText(allergy.reactionDescription, patient);
  const content = [
    "MEMORY_SCHEMA_VERSION: 2",
    "MEMORY_ENTITY: PATIENT_ALLERGY",
    `TENANT_REF: ${allergy.hospitalId}`,
    `SOURCE_ALLERGY_ID: ${allergy.id}`,
    `RECORDED_AT: ${recordedAt}`,
    `MEDICATION_ID: ${allergy.medicationId || "NONE"}`,
    `MEDICATION_LABEL: ${medication ? `${medication.genericName} (${allergy.normalizedIngredient})` : allergy.normalizedIngredient}`,
    `NORMALIZED_INGREDIENT: ${allergy.normalizedIngredient}`,
    `REACTION_DESCRIPTION: ${safeReaction}`,
    `SEVERITY: ${allergy.severity}`,
    `VERIFICATION_STATUS: ${allergy.verificationStatus}`,
  ].join("\n");

  return {
    documentId: `allergy_${allergy.id}`,
    content,
    metadata: {
      schema_version: 2,
      entity_type: "ALLERGY",
      tenant_id: allergy.hospitalId,
      source_allergy_id: allergy.id,
      normalized_ingredient: allergy.normalizedIngredient,
      severity: allergy.severity,
      verification_status: allergy.verificationStatus,
      occurred_at: recordedAt,
    },
  };
}

export function buildPatientPrescriptionPayload({ prescription, medication = null }) {
  const startAt = new Date(prescription.startAt || prescription.createdAt || Date.now()).toISOString();
  const endAt = prescription.endAt ? new Date(prescription.endAt).toISOString() : "NONE";
  const reason = prescription.discontinuationReason
    ? redactPhiText(prescription.discontinuationReason)
    : "NONE";
  const content = [
    "MEMORY_SCHEMA_VERSION: 2",
    "MEMORY_ENTITY: PATIENT_PRESCRIPTION",
    `TENANT_REF: ${prescription.hospitalId}`,
    `SOURCE_PRESCRIPTION_ID: ${prescription.id}`,
    `MEDICATION_ID: ${prescription.medicationId}`,
    `MEDICATION_LABEL: ${medication ? `${medication.genericName} (${medication.normalizedIngredient})` : prescription.medicationId}`,
    `DOSE: ${prescription.doseValue} ${prescription.doseUnit} ${prescription.frequency} (${prescription.route})`,
    `STATUS: ${prescription.status}`,
    `START_AT: ${startAt}`,
    `END_AT: ${endAt}`,
    `DISCONTINUATION_REASON: ${reason}`,
    `RECORD_VERSION: ${prescription.version}`,
  ].join("\n");

  return {
    documentId: `rx_${prescription.id}_v${prescription.version}`,
    content,
    metadata: {
      schema_version: 2,
      entity_type: "PRESCRIPTION",
      tenant_id: prescription.hospitalId,
      source_prescription_id: prescription.id,
      medication_id: prescription.medicationId,
      normalized_ingredient: medication?.normalizedIngredient || "",
      status: prescription.status,
      record_version: String(prescription.version),
      occurred_at: startAt,
    },
  };
}

export async function ensurePatientMemoryBank(hospitalId, patientId) {
  let bank = await MemoryBank.findOne({ hospitalId, scope: "PATIENT", patientId });
  if (!bank) {
    bank = await MemoryBank.create({
      hospitalId,
      scope: "PATIENT",
      patientId,
      hindsightBankRef: patientBankId(hospitalId, patientId),
      status: "ACTIVE",
    });
  }
  return bank;
}

/**
 * Enqueue idempotent patient-bank retain or reconciliation job for a verified/corrected incident.
 */
export async function enqueueIncidentSync({
  incident,
  eventType = "RETAIN_EXPERIENCE",
  syncStatus = eventType === "RECONCILE_EXPERIENCE" ? "RECONCILIATION_REQUIRED" : "PENDING",
}) {
  const bank = await ensurePatientMemoryBank(incident.hospitalId, incident.patientId);
  const idempotencyKey = `${incident.id}:v${incident.version}:${eventType}`;
  return MemorySync.findOneAndUpdate(
    { idempotencyKey },
    {
      $setOnInsert: {
        hospitalId: incident.hospitalId,
        patientId: incident.patientId,
        incidentId: incident.id,
        entityType: "INCIDENT",
        entityId: incident.id,
        bankId: bank.id,
        eventType,
        idempotencyKey,
        status: syncStatus,
        attempts: 0,
      },
    },
    { upsert: true, new: true }
  );
}

/**
 * Enqueue idempotent patient-bank sync for verified allergies or prescription updates.
 */
export async function enqueuePatientRecordSync({
  hospitalId,
  patientId,
  entityType,
  entityId,
  version = 1,
  eventType,
}) {
  const bank = await ensurePatientMemoryBank(hospitalId, patientId);
  const idempotencyKey = `${entityType.toLowerCase()}:${entityId}:v${version}:${eventType}`;
  return MemorySync.findOneAndUpdate(
    { idempotencyKey },
    {
      $setOnInsert: {
        hospitalId,
        patientId,
        incidentId: null,
        entityType,
        entityId,
        bankId: bank.id,
        eventType,
        idempotencyKey,
        status: "PENDING",
        attempts: 0,
      },
    },
    { upsert: true, new: true }
  );
}

export async function enqueueInstitutionalSync(incident) {
  let bank = await MemoryBank.findOne({
    hospitalId: incident.hospitalId,
    scope: "INSTITUTION",
    patientId: null,
  });
  if (!bank) {
    bank = await MemoryBank.create({
      hospitalId: incident.hospitalId,
      scope: "INSTITUTION",
      patientId: null,
      hindsightBankRef: institutionalBankId(incident.hospitalId),
      status: "ACTIVE",
    });
  }

  const idempotencyKey = `${incident.id}:v${incident.version}:RETAIN_INSTITUTIONAL`;
  return MemorySync.findOneAndUpdate(
    { idempotencyKey },
    {
      $setOnInsert: {
        hospitalId: incident.hospitalId,
        incidentId: incident.id,
        bankId: bank.id,
        eventType: "RETAIN_INSTITUTIONAL",
        idempotencyKey,
        status: "PENDING",
        attempts: 0,
      },
    },
    { upsert: true, new: true }
  );
}

export async function recoverStaleProcessingJobs({
  maxAttempts = 5,
  staleMs = env.memorySyncStaleMs,
  hospitalId = null,
} = {}) {
  const cutoff = new Date(Date.now() - staleMs);
  const staleFilter = {
    status: "PROCESSING",
    $or: [
      { processingStartedAt: { $lte: cutoff } },
      { processingStartedAt: null, createdAt: { $lte: cutoff } },
    ],
  };
  if (hospitalId) staleFilter.hospitalId = hospitalId;

  const staleJobs = await MemorySync.find(staleFilter);
  let recovered = 0;
  for (const job of staleJobs) {
    const exhausted = job.attempts >= maxAttempts;
    job.status = exhausted ? "FAILED" : "RETRY";
    job.processingStartedAt = null;
    job.nextRetryAt = new Date();
    job.lastError = exhausted
      ? "Stale processing lease exceeded max retry attempts"
      : "Recovered from stale processing lease";
    await job.save();
    recovered += 1;
  }
  return recovered;
}

export async function processPendingOutbox({
  hindsightGateway,
  batchSize = 25,
  maxAttempts = 5,
  hospitalId = null,
}) {
  await recoverStaleProcessingJobs({ maxAttempts, hospitalId });
  let processed = 0;

  for (let i = 0; i < batchSize; i += 1) {
    const now = new Date();
    const filter = {
      status: { $in: ["PENDING", "RETRY", "RECONCILIATION_REQUIRED"] },
      $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
    };
    if (hospitalId) {
      filter.hospitalId = hospitalId;
    }
    const job = await MemorySync.findOneAndUpdate(
      filter,
      {
        $set: { status: "PROCESSING", processingStartedAt: now },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, new: true }
    );

    if (!job) break;
    processed += 1;

    try {
      let syncRes;

      if (job.eventType === "RETAIN_PATIENT_ALLERGY") {
        const allergy = await PatientAllergy.findById(job.entityId);
        const patient = allergy ? await Patient.findOne({ _id: allergy.patientId, deletedAt: null }) : null;
        if (
          !allergy ||
          !patient ||
          allergy.hospitalId !== job.hospitalId ||
          !["VERIFIED", "CORRECTED"].includes(allergy.verificationStatus)
        ) {
          job.status = "FAILED";
          job.processingStartedAt = null;
          job.lastError = "Allergy missing, cross-tenant, archived patient, or unverified";
          await job.save();
          continue;
        }
        const med = allergy.medicationId ? await Medication.findById(allergy.medicationId) : null;
        const payload = buildPatientAllergyPayload({ allergy, medication: med, patient });
        syncRes = await hindsightGateway.retainPatientExperience(allergy.hospitalId, allergy.patientId, payload);
      } else if (job.eventType === "RETAIN_PATIENT_PRESCRIPTION") {
        const rx = await Prescription.findById(job.entityId);
        const patient = rx ? await Patient.findOne({ _id: rx.patientId, deletedAt: null }) : null;
        if (!rx || !patient || rx.hospitalId !== job.hospitalId) {
          job.status = "FAILED";
          job.processingStartedAt = null;
          job.lastError = "Prescription missing, cross-tenant, or archived patient";
          await job.save();
          continue;
        }
        const med = rx.medicationId ? await Medication.findById(rx.medicationId) : null;
        const payload = buildPatientPrescriptionPayload({ prescription: rx, medication: med });
        const superseded = [];
        for (let v = 1; v < Number(rx.version || 1); v += 1) {
          superseded.push(`rx_${rx.id}_v${v}`);
        }
        syncRes =
          superseded.length > 0 && typeof hindsightGateway.reconcilePatientMemory === "function"
            ? await hindsightGateway.reconcilePatientMemory(rx.hospitalId, rx.patientId, {
                ...payload,
                supersededDocumentIds: superseded,
              })
            : await hindsightGateway.retainPatientExperience(rx.hospitalId, rx.patientId, payload);
      } else {
        const incident = await MedicationIncident.findById(job.incidentId);
        const patient = incident ? await Patient.findOne({ _id: incident.patientId, deletedAt: null }) : null;
        if (
          !incident ||
          !patient ||
          incident.hospitalId !== job.hospitalId ||
          incident.deletedAt !== null ||
          !["VERIFIED", "CORRECTED"].includes(incident.verificationStatus)
        ) {
          job.status = "FAILED";
          job.processingStartedAt = null;
          job.lastError = "Incident missing, cross-tenant, deleted, or not in VERIFIED/CORRECTED status";
          await job.save();
          continue;
        }

        const [medication, interventions, outcomes] = await Promise.all([
          incident.medicationId ? Medication.findById(incident.medicationId) : null,
          Intervention.find({ incidentId: incident.id }).sort({ performedAt: 1 }),
          Outcome.find({ incidentId: incident.id }).sort({ observedAt: 1 }),
        ]);

        if (job.eventType === "RETAIN_INSTITUTIONAL") {
          const instPayload = buildDeidentifiedInstitutionalPayload({
            incident,
            medication,
            interventions,
            outcomes,
          });
          syncRes = await hindsightGateway.retainInstitutionalSignal(incident.hospitalId, instPayload);
        } else {
          const payload = buildPatientMemoryPayload({
            incident,
            medication,
            interventions,
            outcomes,
            patient,
          });
          const supersededDocumentIds = [];
          for (let v = 1; v < Number(incident.version || 1); v += 1) {
            supersededDocumentIds.push(`${incident.id}_v${v}`);
          }
          syncRes =
            job.eventType === "RECONCILE_EXPERIENCE"
              ? await hindsightGateway.reconcilePatientMemory(
                  incident.hospitalId,
                  incident.patientId,
                  { ...payload, supersededDocumentIds }
                )
              : await hindsightGateway.retainPatientExperience(
                  incident.hospitalId,
                  incident.patientId,
                  payload
                );
          await enqueueInstitutionalSync(incident);
        }
      }

      job.status = "SYNCED";
      job.processingStartedAt = null;
      job.hindsightDocumentRef = syncRes?.documentRef || job.idempotencyKey;
      job.syncedAt = new Date();
      job.lastError = null;
      await job.save();

      await recordAudit({
        hospitalId: job.hospitalId,
        actorId: null,
        action: "MEMORY_SYNC",
        resourceType: "MEMORY_SYNC",
        resourceId: job.id,
        outcome: "SUCCESS",
        metadata: {
          incidentId: job.incidentId,
          eventType: job.eventType,
          attempt: job.attempts,
        },
      });
      logger.info("MemorySync job synced", {
        syncId: job.id,
        eventType: job.eventType,
        documentRef: job.hindsightDocumentRef,
        bankId: syncRes?.bankId || null,
        attempt: job.attempts,
        status: "SYNCED",
      });
    } catch (err) {
      const exhausted = job.attempts >= maxAttempts;
      const backoffSeconds = Math.min(300, 2 ** job.attempts * 5);
      job.status = exhausted ? "FAILED" : "RETRY";
      job.processingStartedAt = null;
      job.lastError = err?.message || "Sync failed";
      job.nextRetryAt = new Date(Date.now() + backoffSeconds * 1000);
      await job.save();
      logger.error("MemorySync job failed", {
        syncId: job.id,
        eventType: job.eventType,
        attempt: job.attempts,
        status: job.status,
        error: job.lastError,
      });

      await recordAudit({
        hospitalId: job.hospitalId,
        actorId: null,
        action: "MEMORY_SYNC",
        resourceType: "MEMORY_SYNC",
        resourceId: job.id,
        outcome: "FAILURE",
        metadata: {
          incidentId: job.incidentId,
          status: job.status,
          attempt: job.attempts,
        },
      });
    }
  }

  return processed;
}
