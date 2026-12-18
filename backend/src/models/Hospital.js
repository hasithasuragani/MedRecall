import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const hospitalSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    name: { type: String, required: true, trim: true },
    status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE", required: true },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const Hospital = mongoose.model("Hospital", hospitalSchema);
