import {
  CAUSALITY_STATUSES,
  INCIDENT_TYPES,
  REPORTED_SOURCES,
  SEVERITIES,
  VERIFICATION_STATUSES,
} from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const medicationIncidentSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    encounterId: { type: String, ref: "Encounter", required: true, index: true },
    prescriptionId: { type: String, ref: "Prescription", default: null, index: true },
    medicationId: { type: String, ref: "Medication", default: null, index: true },
    sourceDocumentId: { type: String, ref: "Document", default: null },
    incidentType: { type: String, enum: INCIDENT_TYPES, required: true },
    description: { type: String, required: true, trim: true },
    severity: { type: String, enum: SEVERITIES, default: "UNKNOWN", required: true },
    causalityStatus: {
      type: String,
      enum: CAUSALITY_STATUSES,
      default: "UNASSESSED",
      required: true,
    },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "DRAFT",
      required: true,
    },
    reportedSource: {
      type: String,
      enum: REPORTED_SOURCES,
      default: "CLINICIAN",
      required: true,
    },
    occurredAt: { type: Date, default: null },
    verifiedBy: { type: String, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    version: { type: Number, default: 1, required: true },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

medicationIncidentSchema.index({ hospitalId: 1, patientId: 1, occurredAt: -1 });
medicationIncidentSchema.index({ hospitalId: 1, medicationId: 1, occurredAt: -1 });

export const MedicationIncident = mongoose.model("MedicationIncident", medicationIncidentSchema);
