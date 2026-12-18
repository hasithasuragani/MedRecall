import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const OVERVIEW_STATUSES = ["READY", "PARTIAL", "STALE", "UNAVAILABLE"];

const patientContextOverviewSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    status: { type: String, enum: OVERVIEW_STATUSES, default: "READY", required: true },
    stale: { type: Boolean, default: false, required: true },
    staleReason: { type: String, default: null },
    triggeredBy: { type: String, default: "SYSTEM", required: true },
    contextVersion: { type: Number, default: 1, required: true },
    overviewJson: { type: mongoose.Schema.Types.Mixed, required: true },
    hindsightStatus: { type: String, default: "EMPTY", required: true },
    missingInformation: { type: [mongoose.Schema.Types.Mixed], default: [] },
    evidenceSources: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lastGeneratedAt: { type: Date, default: () => new Date(), required: true },
    updatedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientContextOverviewSchema.index({ hospitalId: 1, patientId: 1 }, { unique: true });

export const PatientContextOverview = mongoose.model(
  "PatientContextOverview",
  patientContextOverviewSchema
);
export { OVERVIEW_STATUSES };
