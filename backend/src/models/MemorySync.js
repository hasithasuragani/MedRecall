import { SYNC_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const memorySyncSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    incidentId: { type: String, ref: "MedicationIncident", required: true, index: true },
    bankId: { type: String, ref: "MemoryBank", required: true },
    eventType: {
      type: String,
      enum: ["RETAIN_EXPERIENCE", "RECONCILE_EXPERIENCE", "RETAIN_INSTITUTIONAL"],
      default: "RETAIN_EXPERIENCE",
      required: true,
    },
    idempotencyKey: { type: String, required: true, unique: true },
    status: { type: String, enum: SYNC_STATUSES, default: "PENDING", required: true },
    attempts: { type: Number, default: 0, required: true },
    nextRetryAt: { type: Date, default: () => new Date() },
    lastError: { type: String, default: null },
    hindsightDocumentRef: { type: String, default: null },
    syncedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

memorySyncSchema.index({ status: 1, createdAt: 1 });

export const MemorySync = mongoose.model("MemorySync", memorySyncSchema);
