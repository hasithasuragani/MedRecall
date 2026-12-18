import { Medication } from "../models/index.js";
import { lookupRxNormConcept } from "./knowledge/rxnormAdapter.js";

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

const SALT_SUFFIXES = [
  "sodium",
  "potassium",
  "hydrochloride",
  "hcl",
  "maleate",
  "tartrate",
  "mesylate",
];

function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function splitIngredientTokens(normalizedName) {
  const cleaned = String(normalizedName || "")
    .trim()
    .toLowerCase();
  if (!cleaned) return [];
  const parts = cleaned
    .split(/[-/+&,]|\band\b/i)
    .map((p) => p.trim())
    .map((p) => {
      if (p === "clavulanic acid" || p === "clavulanate potassium") return "clavulanate";
      return p;
    })
    .filter((p) => p.length >= 3 && !SALT_SUFFIXES.includes(p))
    .map((p) =>
      p.replace(/\s+(sodium|potassium|hydrochloride|hcl|maleate|tartrate|mesylate)$/i, "").trim()
    );

  const tokens = new Set([cleaned]);
  for (const p of parts) {
    if (p) tokens.add(BRAND_TO_INGREDIENT[p] || p);
  }
  return Array.from(tokens);
}

export function normalizeMedicationName(rawName) {
  const cleaned = String(rawName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  const token = cleaned.split(" ")[0] || cleaned;
  return BRAND_TO_INGREDIENT[cleaned] || BRAND_TO_INGREDIENT[token] || cleaned;
}

export async function resolveMedicationIdentity(rawQuery, options = {}) {
  const raw = String(rawQuery || "").trim();
  const normalized = normalizeMedicationName(raw);
  const localIngredients = splitIngredientTokens(normalized);

  let rxnormData = null;
  if (options.useRxNorm) {
    const rxRes = await lookupRxNormConcept(raw || normalized, {
      fetchFn: options.fetchFn,
      allowExternal: options.allowExternal,
      forceRefresh: options.forceRefresh,
    }).catch(() => null);
    if (rxRes?.dataStatus === "AVAILABLE" && rxRes.content) {
      rxnormData = rxRes.content;
    }
  }

  const allIngredients = Array.from(
    new Set([
      ...localIngredients,
      ...(rxnormData?.ingredients || []).flatMap((ing) => splitIngredientTokens(ing)),
    ])
  ).filter(Boolean);

  const orClauses = [
    { normalizedIngredient: { $in: allIngredients } },
    { ingredients: { $in: allIngredients } },
    { genericName: new RegExp(`^${escapeRegex(normalized)}$`, "i") },
  ];
  if (raw) {
    orClauses.push({ brandName: new RegExp(`^${escapeRegex(raw)}$`, "i") });
  }
  for (const ing of allIngredients) {
    orClauses.push({ normalizedIngredient: new RegExp(`\\b${escapeRegex(ing)}\\b`, "i") });
  }

  const catalogMatches = await Medication.find({ $or: orClauses }).limit(15);

  return {
    query: rawQuery,
    normalizedIngredient: catalogMatches[0]?.normalizedIngredient || normalized,
    ingredients: allIngredients,
    matchedCatalogIds: catalogMatches.map((m) => m.id),
    medications: catalogMatches,
    rxCui: rxnormData?.rxcui || catalogMatches[0]?.rxCui || null,
    drugClasses: rxnormData?.drugClasses || catalogMatches[0]?.drugClasses || [],
    isAmbiguous: Boolean(rxnormData?.isAmbiguous),
    ambiguousMatches: rxnormData?.ambiguousMatches || [],
    lookupSource: rxnormData ? "RXNORM" : "LOCAL_FALLBACK",
    lookupTimestamp: new Date().toISOString(),
  };
}
