import { INTERVENTION_TYPES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const interventionSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    incidentId: { type: String, ref: "MedicationIncident", required: true, index: true },
    interventionType: { type: String, enum: INTERVENTION_TYPES, required: true },
    description: { type: String, required: true, trim: true },
    alternativeMedicationId: { type: String, ref: "Medication", default: null },
    performedBy: { type: String, ref: "User", required: true },
    performedAt: { type: Date, required: true },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

export const Intervention = mongoose.model("Intervention", interventionSchema);
