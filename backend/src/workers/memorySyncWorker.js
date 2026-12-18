import {
  Intervention,
  Medication,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  Outcome,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { institutionalBankId } from "../integrations/hindsightClient.js";

/**
 * Build minimal versioned patient memory content (no direct patient identifiers).
 */
export function buildPatientMemoryPayload({ incident, medication, interventions, outcomes }) {
  const medLabel = medication
    ? `${medication.genericName} (${medication.normalizedIngredient})`
    : "Unspecified medication";
  const ivSummary = interventions.length
    ? interventions
        .map(
          (iv) =>
            `${iv.interventionType}: ${iv.description} (${new Date(iv.performedAt).toISOString()})`
        )
        .join("; ")
    : "None documented";
  const altMeds = interventions
    .filter((iv) => iv.alternativeMedicationId)
    .map((iv) => iv.alternativeMedicationId);
  const outcomeSummary = outcomes.length
    ? outcomes
        .map(
          (o) => `${o.outcomeStatus}: ${o.description} (${new Date(o.observedAt).toISOString()})`
        )
        .join("; ")
    : "NOT_DOCUMENTED";

  const eventDate = new Date(incident.occurredAt || incident.createdAt).toISOString();
  const docIds = incident.sourceDocumentId ? [incident.sourceDocumentId] : [];

  const content = [
    "MEMORY_SCHEMA_VERSION: 1",
    `TENANT_REF: ${incident.hospitalId}`,
    `SOURCE_INCIDENT_ID: ${incident.id}`,
    `SOURCE_ENCOUNTER_ID: ${incident.encounterId}`,
    `EVENT_DATE: ${eventDate}`,
    `MEDICATION_ID: ${incident.medicationId || "NONE"}`,
    `MEDICATION_LABEL: ${medLabel}`,
    `INCIDENT_TYPE: ${incident.incidentType}`,
    `DESCRIPTION: ${incident.description}`,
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

export async function processPendingOutbox({
  hindsightGateway,
  batchSize = 25,
  maxAttempts = 5,
  hospitalId = null,
}) {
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
        $set: { status: "PROCESSING" },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1 }, new: true }
    );

    if (!job) break;
    processed += 1;

    try {
      const incident = await MedicationIncident.findById(job.incidentId);
      if (
        !incident ||
        incident.hospitalId !== job.hospitalId ||
        incident.deletedAt !== null ||
        !["VERIFIED", "CORRECTED"].includes(incident.verificationStatus)
      ) {
        job.status = "FAILED";
        job.lastError = "Incident missing, cross-tenant, deleted, or not in VERIFIED/CORRECTED status";
        await job.save();
        continue;
      }

      const [medication, interventions, outcomes] = await Promise.all([
        incident.medicationId ? Medication.findById(incident.medicationId) : null,
        Intervention.find({ incidentId: incident.id }).sort({ performedAt: 1 }),
        Outcome.find({ incidentId: incident.id }).sort({ observedAt: 1 }),
      ]);

      let syncRes;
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
        });
        syncRes =
          job.eventType === "RECONCILE_EXPERIENCE"
            ? await hindsightGateway.reconcilePatientMemory(
                incident.hospitalId,
                incident.patientId,
                payload
              )
            : await hindsightGateway.retainPatientExperience(
                incident.hospitalId,
                incident.patientId,
                payload
              );
        await enqueueInstitutionalSync(incident);
      }

      job.status = "SYNCED";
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
    } catch (err) {
      const exhausted = job.attempts >= maxAttempts;
      const backoffSeconds = Math.min(300, 2 ** job.attempts * 5);
      job.status = exhausted ? "FAILED" : "RETRY";
      job.lastError = err?.message || "Sync failed";
      job.nextRetryAt = new Date(Date.now() + backoffSeconds * 1000);
      await job.save();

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
