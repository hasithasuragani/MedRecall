import { OUTCOME_STATUSES, VERIFICATION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const outcomeSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    incidentId: { type: String, ref: "MedicationIncident", required: true, index: true },
    outcomeStatus: { type: String, enum: OUTCOME_STATUSES, required: true },
    description: { type: String, required: true, trim: true },
    observedAt: { type: Date, required: true },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "PENDING_REVIEW",
      required: true,
    },
    verifiedBy: { type: String, ref: "User", default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

outcomeSchema.index({ incidentId: 1, observedAt: 1 });

export const Outcome = mongoose.model("Outcome", outcomeSchema);
