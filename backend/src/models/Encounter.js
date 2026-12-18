import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const encounterSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    patientId: { type: String, ref: "Patient", required: true, index: true },
    clinicianId: {
      type: String,
      ref: "User",
      default: null,
      required: function clinicianRequired() {
        return this.encounterOrigin !== "PATIENT_SELF_REPORT";
      },
    },
    encounterOrigin: {
      type: String,
      enum: ["CLINICIAN", "PATIENT_SELF_REPORT"],
      default: "CLINICIAN",
      required: true,
    },
    department: { type: String, trim: true, default: "" },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
  },
  baseSchemaOptions()
);

encounterSchema.index({ hospitalId: 1, patientId: 1, startedAt: -1 });

export const Encounter = mongoose.model("Encounter", encounterSchema);
