import { VERIFICATION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const clinicianReviewSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    incidentId: { type: String, ref: "MedicationIncident", required: true, index: true },
    reviewerId: { type: String, ref: "User", required: true },
    decision: { type: String, enum: VERIFICATION_STATUSES, required: true },
    correctionJson: { type: mongoose.Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    reviewedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const ClinicianReview = mongoose.model("ClinicianReview", clinicianReviewSchema);
