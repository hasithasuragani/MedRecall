import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const patientLinkTokenSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    tokenHint: { type: String, required: true },
    issuedBy: { type: String, ref: "User", required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    usedByUserId: { type: String, ref: "User", default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientLinkTokenSchema.index({ hospitalId: 1, patientId: 1, usedAt: 1 });

export const PatientLinkToken = mongoose.model("PatientLinkToken", patientLinkTokenSchema);

