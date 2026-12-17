import { MEDICATION_EVENT_TYPES, REPORTED_SOURCES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const medicationEventSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    encounterId: { type: String, ref: "Encounter", default: null },
    medicationId: { type: String, ref: "Medication", default: null, index: true },
    prescriptionId: { type: String, ref: "Prescription", default: null },
    incidentId: { type: String, ref: "MedicationIncident", default: null },
    eventType: { type: String, enum: MEDICATION_EVENT_TYPES, required: true },
    summary: { type: String, required: true, trim: true },
    reportedSource: { type: String, enum: REPORTED_SOURCES, default: "CLINICIAN", required: true },
    actorId: { type: String, ref: "User", required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    occurredAt: { type: Date, default: () => new Date(), required: true },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

medicationEventSchema.index({ hospitalId: 1, patientId: 1, occurredAt: -1 });

export const MedicationEvent = mongoose.model("MedicationEvent", medicationEventSchema);
