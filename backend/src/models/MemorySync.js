import { SYNC_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const memorySyncSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", default: null, index: true },
    incidentId: { type: String, ref: "MedicationIncident", default: null, index: true },
    entityType: {
      type: String,
      enum: ["INCIDENT", "ALLERGY", "PRESCRIPTION"],
      default: "INCIDENT",
      required: true,
    },
    entityId: { type: String, default: null },
    bankId: { type: String, ref: "MemoryBank", required: true },
    eventType: {
      type: String,
      enum: [
        "RETAIN_EXPERIENCE",
        "RECONCILE_EXPERIENCE",
        "RETAIN_INSTITUTIONAL",
        "RETAIN_PATIENT_ALLERGY",
        "RETAIN_PATIENT_PRESCRIPTION",
      ],
      default: "RETAIN_EXPERIENCE",
      required: true,
    },
    idempotencyKey: { type: String, required: true, unique: true },
    status: { type: String, enum: SYNC_STATUSES, default: "PENDING", required: true },
    attempts: { type: Number, default: 0, required: true },
    processingStartedAt: { type: Date, default: null },
    nextRetryAt: { type: Date, default: () => new Date() },
    lastError: { type: String, default: null },
    hindsightDocumentRef: { type: String, default: null },
    syncedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

memorySyncSchema.index({ status: 1, createdAt: 1 });
memorySyncSchema.index({ status: 1, processingStartedAt: 1 });

export const MemorySync = mongoose.model("MemorySync", memorySyncSchema);
