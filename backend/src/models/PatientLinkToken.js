import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const patientLinkTokenSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    issuedBy: { type: String, ref: "User", required: true },
    allowedEmail: { type: String, default: null, lowercase: true, trim: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    usedByUserId: { type: String, ref: "User", default: null },
    revokedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientLinkTokenSchema.index({ hospitalId: 1, patientId: 1, createdAt: -1 });

export const PatientLinkToken = mongoose.model("PatientLinkToken", patientLinkTokenSchema);

