import { VERIFICATION_STATUSES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const documentExtractionSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    documentId: { type: String, ref: "Document", required: true, index: true },
    extractedJson: { type: mongoose.Schema.Types.Mixed, required: true },
    modelName: { type: String, required: true },
    promptVersion: { type: String, required: true },
    confidenceJson: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "PENDING_REVIEW",
      required: true,
    },
    reviewedBy: { type: String, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const DocumentExtraction = mongoose.model("DocumentExtraction", documentExtractionSchema);
