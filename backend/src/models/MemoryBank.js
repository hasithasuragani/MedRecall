import { MEMORY_BANK_SCOPES } from "./enums.js";
import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const memoryBankSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    hospitalId: { type: String, ref: "Hospital", required: true, index: true },
    scope: { type: String, enum: MEMORY_BANK_SCOPES, required: true },
    patientId: { type: String, ref: "Patient", default: null },
    hindsightBankRef: { type: String, required: true, unique: true },
    status: { type: String, enum: ["ACTIVE", "INACTIVE"], default: "ACTIVE", required: true },
    createdAt: { type: Date, default: () => new Date(), required: true },
  },
  baseSchemaOptions()
);

memoryBankSchema.index({ hospitalId: 1, scope: 1, patientId: 1 }, { unique: true });

export const MemoryBank = mongoose.model("MemoryBank", memoryBankSchema);
