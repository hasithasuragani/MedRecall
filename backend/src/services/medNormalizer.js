import { Medication } from "../models/index.js";

const BRAND_TO_INGREDIENT = {
  amoxil: "amoxicillin",
  augmentin: "amoxicillin-clavulanate",
  lipitor: "atorvastatin",
  glucophage: "metformin",
  norvasc: "amlodipine",
  coumadin: "warfarin",
  zestril: "lisinopril",
  prinivil: "lisinopril",
  tylenol: "acetaminophen",
  paracetamol: "acetaminophen",
  advil: "ibuprofen",
  motrin: "ibuprofen",
  lasix: "furosemide",
};

export function normalizeMedicationName(rawName) {
  const cleaned = String(rawName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const token = cleaned.split(" ")[0] || cleaned;
  return BRAND_TO_INGREDIENT[cleaned] || BRAND_TO_INGREDIENT[token] || cleaned;
}

export async function resolveMedicationIdentity(rawQuery) {
  const normalized = normalizeMedicationName(rawQuery);
  const catalogMatches = await Medication.find({
    $or: [
      { normalizedIngredient: normalized },
      { genericName: new RegExp(`^${escapeRegex(normalized)}$`, "i") },
      { brandName: new RegExp(`^${escapeRegex(rawQuery.trim())}$`, "i") },
    ],
  }).limit(10);

  return {
    query: rawQuery,
    normalizedIngredient: catalogMatches[0]?.normalizedIngredient || normalized,
    matchedCatalogIds: catalogMatches.map((m) => m.id),
    medications: catalogMatches,
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
