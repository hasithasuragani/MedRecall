import { RETRIEVAL_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const medicationReviewSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    medicationId: { type: String, ref: "Medication", required: true },
    encounterId: { type: String, ref: "Encounter", default: null },
    clinicianId: { type: String, ref: "User", required: true },
    reviewContext: { type: String, default: "" },
    retrievalStatus: { type: String, enum: RETRIEVAL_STATUSES, required: true },
    alertCategory: { type: String, required: true },
    summary: { type: String, required: true },
    evidence: { type: [mongoose.Schema.Types.Mixed], default: [] },
    limitations: { type: [String], default: [] },
    intelligenceReport: { type: mongoose.Schema.Types.Mixed, default: null },
    evidenceSources: { type: [mongoose.Schema.Types.Mixed], default: [] },
    missingInformation: { type: [mongoose.Schema.Types.Mixed], default: [] },
    disposition: {
      type: String,
      enum: ["PENDING", "ACKNOWLEDGED", "ALTERNATIVE_CONSIDERED", "PROCEEDED_WITH_MONITORING", "DEFERRED"],
      default: "PENDING",
    },
    recallLatencyMs: { type: Number, default: 0 },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

medicationReviewSchema.index({ hospitalId: 1, patientId: 1, createdAt: -1 });

export const MedicationReview = mongoose.model("MedicationReview", medicationReviewSchema);
