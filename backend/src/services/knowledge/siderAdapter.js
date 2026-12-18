import fs from "node:fs/promises";
import { env } from "../../config/env.js";

/**
 * SIDER 4.1 Evaluation & Optional Local Research Adapter:
 * - Data availability: Static TSV dumps at sideeffects.embl.de; no official maintained REST API.
 * - Maintenance status: Last released SIDER 4.1 (October 2015) — outdated for current drugs.
 * - Licensing: Creative Commons Attribution-NonCommercial-ShareAlike 4.0 (CC-BY-NC-SA 4.0),
 *   requiring explicit non-commercial/attribution review before hospital/commercial use.
 *
 * Therefore SIDER is NOT a mandatory runtime dependency. If an institution provisions a vetted
 * local TSV file via SIDER_DATA_PATH (columns: drug_name \t umls_id \t meddra_term), this adapter
 * reads it safely; otherwise it returns NOT_CONFIGURED with full transparency.
 */
export async function lookupSiderEvidence(
  ingredientNames = [],
  { siderDataPath = env.siderDataPath } = {}
) {
  const baseEvaluation = {
    datasetVersion: "SIDER 4.1 (October 2015)",
    license: "CC-BY-NC-SA 4.0 (Non-Commercial)",
    maintenanceStatus: "UNMAINTAINED_SINCE_2015",
    mandatoryDependency: false,
  };

  if (!siderDataPath) {
    return {
      source: "SIDER",
      dataStatus: "NOT_CONFIGURED",
      stale: false,
      content: {
        ...baseEvaluation,
        findings: [],
      },
      sourceUrl: "http://sideeffects.embl.de/",
      errorDetail:
        "SIDER_DATA_PATH not configured; SIDER 4.1 has no official REST API, is unmaintained since 2015, and carries a CC-BY-NC-SA 4.0 non-commercial license.",
    };
  }

  try {
    const raw = await fs.readFile(siderDataPath, "utf8");
    const needles = new Set(ingredientNames.map((n) => String(n || "").toLowerCase().trim()).filter(Boolean));
    const matches = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line.startsWith("#")) continue;
      const parts = line.split("\t");
      const drug = (parts[0] || "").trim().toLowerCase();
      if (needles.has(drug) && parts[2]) {
        matches.push({
          ingredient: drug,
          umlsConceptId: (parts[1] || "").trim() || null,
          sideEffectTerm: parts[2].trim(),
        });
      }
      if (matches.length >= 20) break;
    }

    return {
      source: "SIDER",
      dataStatus: matches.length ? "AVAILABLE" : "EMPTY",
      stale: false,
      content: {
        ...baseEvaluation,
        findings: matches,
      },
      sourceUrl: "http://sideeffects.embl.de/",
      retrievedAt: new Date(),
      errorDetail: null,
    };
  } catch (err) {
    return {
      source: "SIDER",
      dataStatus: "KNOWLEDGE_UNAVAILABLE",
      stale: false,
      content: { ...baseEvaluation, findings: [] },
      sourceUrl: "http://sideeffects.embl.de/",
      errorDetail: `Unable to read SIDER_DATA_PATH: ${err?.message || "read error"}`,
    };
  }
}
