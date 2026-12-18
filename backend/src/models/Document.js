import { DOCUMENT_EXTRACTION_STATUSES, VERIFICATION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const documentSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    encounterId: { type: String, ref: "Encounter", default: null, index: true },
    uploadedBy: { type: String, ref: "User", required: true },
    storageKey: { type: String, required: true, unique: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    checksum: { type: String, required: true },
    extractionStatus: {
      type: String,
      enum: DOCUMENT_EXTRACTION_STATUSES,
      default: "PENDING",
      required: true,
    },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "PENDING_REVIEW",
      required: true,
    },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

documentSchema.index({ hospitalId: 1, patientId: 1, encounterId: 1 });

export const Document = mongoose.model("Document", documentSchema);
