import { baseSchemaOptions, mongoose, uuidPrimaryKey } from "./schemaHelpers.js";

const medicationSchema = new mongoose.Schema(
  {
    _id: uuidPrimaryKey(),
    normalizedIngredient: { type: String, required: true, lowercase: true, trim: true, index: true },
    ingredients: { type: [String], default: [] },
    rxCui: { type: String, trim: true, default: null },
    drugClasses: { type: [String], default: [] },
    genericName: { type: String, required: true, trim: true },
    brandName: { type: String, trim: true, default: null },
    strength: { type: String, trim: true, default: null },
    dosageForm: { type: String, trim: true, default: null },
    route: { type: String, trim: true, default: null },
  },
  baseSchemaOptions()
);

medicationSchema.index({ normalizedIngredient: 1, genericName: 1 });

export const Medication = mongoose.model("Medication", medicationSchema);
