import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const patientSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientCode: { type: String, required: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    dateOfBirth: { type: Date, default: null },
    gender: { type: String, default: null, trim: true },
    contactPhone: { type: String, default: null, trim: true },
    contactEmail: { type: String, default: null, lowercase: true, trim: true },
    address: { type: String, default: null, trim: true },
    emergencyContactName: { type: String, default: null, trim: true },
    emergencyContactPhone: { type: String, default: null, trim: true },
    medicalHistorySummary: { type: String, default: null, trim: true },
    isSynthetic: { type: Boolean, default: false, required: true },
    deletedAt: { type: Date, default: null },
    createdAt: { type: Date, default: () => new Date(), required: true },
    updatedAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

patientSchema.pre("save", function updateTimestamp(next) {
  this.updatedAt = new Date();
  next();
});

patientSchema.index(
  { hospitalId: 1, patientCode: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);

export const Patient = mongoose.model("Patient", patientSchema);
