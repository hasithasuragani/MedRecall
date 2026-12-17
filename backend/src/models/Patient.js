import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const patientSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientCode: { type: String, required: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    dateOfBirth: { type: Date, default: null },
    isSynthetic: { type: Boolean, default: false, required: true },
    deletedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientSchema.index({ hospitalId: 1, patientCode: 1 }, { unique: true });

export const Patient = mongoose.model("Patient", patientSchema);
