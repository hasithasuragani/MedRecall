import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const KNOWLEDGE_SOURCES = [
  "RXNORM",
  "DAILYMED",
  "OPENFDA_LABEL",
  "OPENFDA_FAERS",
  "SIDER",
  "DRUG_INTERACTION_API",
];

const KNOWLEDGE_STATUSES = [
  "AVAILABLE",
  "EMPTY",
  "KNOWLEDGE_UNAVAILABLE",
  "NOT_CONFIGURED",
  "STALE",
];

const medicalKnowledgeCacheSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    cacheKey: { type: String, required: true, unique: true },
    source: { type: String, enum: KNOWLEDGE_SOURCES, required: true, index: true },
    sourceRecordId: { type: String, default: null },
    normalizedMedicationId: { type: String, required: true, lowercase: true, trim: true, index: true },
    content: { type: mongoose.Schema.Types.Mixed, default: null },
    sourceUrl: { type: String, default: null },
    effectiveDate: { type: String, default: null },
    retrievedAt: { type: Date, default: () => new Date(), required: true },
    lastValidatedAt: { type: Date, default: () => new Date(), required: true },
    expiresAt: { type: Date, required: true, index: true },
    version: { type: String, default: "1.0.0", required: true },
    dataStatus: { type: String, enum: KNOWLEDGE_STATUSES, default: "AVAILABLE", required: true },
    errorDetail: { type: String, default: null },
  },
  baseSchemaOptions()
);

medicalKnowledgeCacheSchema.index({ source: 1, normalizedMedicationId: 1 });

export const MedicalKnowledgeCache = mongoose.model(
  "MedicalKnowledgeCache",
  medicalKnowledgeCacheSchema
);
export { KNOWLEDGE_SOURCES, KNOWLEDGE_STATUSES };
