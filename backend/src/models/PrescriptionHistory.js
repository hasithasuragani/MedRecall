import { PRESCRIPTION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const prescriptionHistorySchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    prescriptionId: { type: String, ref: "Prescription", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    medicationId: { type: String, ref: "Medication", required: true },
    version: { type: Number, required: true },
    changeType: {
      type: String,
      enum: ["INITIATED", "DOSE_CHANGED", "STATUS_CHANGED", "DISCONTINUED"],
      required: true,
    },
    doseValue: { type: Number, required: true },
    doseUnit: { type: String, required: true },
    frequency: { type: String, required: true },
    route: { type: String, required: true },
    status: { type: String, enum: PRESCRIPTION_STATUSES, required: true },
    changeReason: { type: String, default: "" },
    changedBy: { type: String, ref: "User", required: true },
    changedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

prescriptionHistorySchema.index({ prescriptionId: 1, version: 1 }, { unique: true });

export const PrescriptionHistory = mongoose.model(
  "PrescriptionHistory",
  prescriptionHistorySchema
);
