import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const auditLogSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", default: null, index: true },
    actorId: { type: String, ref: "User", default: null, index: true },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: null },
    requestId: { type: String, required: true },
    occurredAt: { type: Date, default: () => new Date(), required: true },
    outcome: { type: String, enum: ["SUCCESS", "DENIED", "FAILURE"], required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  baseSchemaOptions()
);

auditLogSchema.index({ hospitalId: 1, occurredAt: -1 });

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
