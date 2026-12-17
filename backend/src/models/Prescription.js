import { PRESCRIPTION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const prescriptionSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", default: null, index: true },
    encounterId: { type: String, ref: "Encounter", required: true, index: true },
    medicationId: { type: String, ref: "Medication", required: true, index: true },
    prescriberId: { type: String, ref: "User", default: null },
    doseValue: { type: Number, required: true, min: 0 },
    doseUnit: { type: String, required: true, trim: true },
    frequency: { type: String, required: true, trim: true },
    route: { type: String, required: true, trim: true },
    status: { type: String, enum: PRESCRIPTION_STATUSES, default: "ACTIVE", required: true },
    discontinuationReason: { type: String, default: null },
    version: { type: Number, default: 1, required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const Prescription = mongoose.model("Prescription", prescriptionSchema);
