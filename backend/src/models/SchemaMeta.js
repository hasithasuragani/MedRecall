import { baseSchemaOptions, mongoose } from "./schemaHelpers.js";

const schemaMetaSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    schemaVersion: { type: String, required: true },
    initializedAt: { type: Date, default: () => new Date(), required: true },
    updatedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const SchemaMeta = mongoose.model("SchemaMeta", schemaMetaSchema);
