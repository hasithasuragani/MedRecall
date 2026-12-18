import { MedicationEvent } from "../models/index.js";

/**
 * Append an immutable medication experience event to the patient's longitudinal ledger.
 */
export async function emitMedicationEvent({
  hospitalId,
  patientId,
  encounterId = null,
  medicationId = null,
  prescriptionId = null,
  incidentId = null,
  eventType,
  summary,
  reportedSource = "CLINICIAN",
  actorId,
  metadata = {},
  occurredAt = new Date(),
}) {
  return MedicationEvent.create({
    hospitalId,
    patientId,
    encounterId,
    medicationId,
    prescriptionId,
    incidentId,
    eventType,
    summary,
    reportedSource,
    actorId,
    metadata,
    occurredAt,
  });
}
