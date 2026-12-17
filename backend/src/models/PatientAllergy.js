import { ALLERGY_SEVERITIES, REPORTED_SOURCES, VERIFICATION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const patientAllergySchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    medicationId: { type: String, ref: "Medication", default: null },
    normalizedIngredient: { type: String, required: true, lowercase: true, trim: true },
    reactionDescription: { type: String, required: true, trim: true },
    severity: { type: String, enum: ALLERGY_SEVERITIES, default: "UNKNOWN", required: true },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "PENDING_REVIEW",
      required: true,
    },
    reportedSource: {
      type: String,
      enum: REPORTED_SOURCES,
      default: "CLINICIAN",
      required: true,
    },
    recordedBy: { type: String, ref: "User", required: true },
    recordedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientAllergySchema.index({ hospitalId: 1, patientId: 1, normalizedIngredient: 1 });

export const PatientAllergy = mongoose.model("PatientAllergy", patientAllergySchema);
