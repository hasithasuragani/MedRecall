import { env } from "../config/env.js";
import {
  Document,
  Intervention,
  Medication,
  MedicationIncident,
  MemorySync,
  Patient,
} from "../models/index.js";

export async function getInstitutionalPatterns({
  hospitalId,
  medicationId = null,
  windowDays = 180,
  minThreshold = env.patternMinCaseThreshold,
}) {
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  const incidentFilter = {
    hospitalId,
    verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
    createdAt: { $gte: since },
  };
  if (medicationId) {
    incidentFilter.medicationId = medicationId;
  }

  const [incidents, totalPatientsInTenant] = await Promise.all([
    MedicationIncident.find(incidentFilter),
    Patient.countDocuments({ hospitalId }),
  ]);

  const medIds = Array.from(new Set(incidents.map((i) => i.medicationId).filter(Boolean)));
  const incidentIds = incidents.map((i) => i.id);

  const [meds, interventions] = await Promise.all([
    Medication.find({ _id: { $in: medIds } }),
    Intervention.find({ incidentId: { $in: incidentIds } }),
  ]);

  const medMap = new Map(meds.map((m) => [m.id, m]));
  const ivByIncident = new Map();
  for (const iv of interventions) {
    const arr = ivByIncident.get(iv.incidentId) || [];
    arr.push(iv);
    ivByIncident.set(iv.incidentId, arr);
  }

  const groups = new Map();
  for (const inc of incidents) {
    const med = inc.medicationId ? medMap.get(inc.medicationId) : null;
    const ingredient = med?.normalizedIngredient || "unspecified";
    const key = `${ingredient}::${inc.incidentType}`;

    if (!groups.has(key)) {
      groups.set(key, {
        normalizedIngredient: ingredient,
        genericName: med?.genericName || "Unspecified",
        incidentType: inc.incidentType,
        caseCount: 0,
        distinctPatients: new Set(),
        severityBreakdown: {},
        causalityBreakdown: {},
        interventionCounts: {},
      });
    }

    const g = groups.get(key);
    g.caseCount += 1;
    g.distinctPatients.add(inc.patientId);
    g.severityBreakdown[inc.severity] = (g.severityBreakdown[inc.severity] || 0) + 1;
    g.causalityBreakdown[inc.causalityStatus] =
      (g.causalityBreakdown[inc.causalityStatus] || 0) + 1;

    for (const iv of ivByIncident.get(inc.id) || []) {
      g.interventionCounts[iv.interventionType] =
        (g.interventionCounts[iv.interventionType] || 0) + 1;
    }
  }

  const signals = [];
  let suppressedGroupsCount = 0;

  for (const g of groups.values()) {
    if (g.caseCount < minThreshold) {
      suppressedGroupsCount += 1;
      continue;
    }
    const topIntervention =
      Object.entries(g.interventionCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "NONE";

    // Strictly de-identified aggregate output (no patientId, names, or encounterId)
    signals.push({
      normalizedIngredient: g.normalizedIngredient,
      genericName: g.genericName,
      incidentType: g.incidentType,
      caseCount: g.caseCount,
      affectedPatientCount: g.distinctPatients.size,
      denominatorPatients: totalPatientsInTenant,
      ratePer100Patients:
        totalPatientsInTenant > 0
          ? Number(((g.distinctPatients.size / totalPatientsInTenant) * 100).toFixed(1))
          : 0,
      severityBreakdown: g.severityBreakdown,
      causalityBreakdown: g.causalityBreakdown,
      topInterventionType: topIntervention,
    });
  }

  signals.sort((a, b) => b.caseCount - a.caseCount);

  return {
    windowDays,
    since: since.toISOString(),
    minCaseThreshold: minThreshold,
    sampleSize: incidents.length,
    denominatorPatients: totalPatientsInTenant,
    suppressedGroupsCount,
    signals,
    limitations: [
      "Aggregate signal for clinician/safety review only; does not establish causality.",
      `Groups with fewer than ${minThreshold} verified cases are suppressed for privacy and statistical stability.`,
      "Denominator reflects registered synthetic/tenant patients and may reflect reporting bias.",
    ],
  };
}

export async function getDashboardMetrics({ hospitalId, role }) {
  const [
    patientCount,
    pendingReviewsCount,
    verifiedIncidentsCount,
    pendingDocumentsCount,
    syncCountsRaw,
    recentIncidents,
  ] = await Promise.all([
    Patient.countDocuments({ hospitalId }),
    MedicationIncident.countDocuments({
      hospitalId,
      verificationStatus: { $in: ["DRAFT", "PENDING_REVIEW"] },
    }),
    MedicationIncident.countDocuments({
      hospitalId,
      verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
    }),
    Document.countDocuments({ hospitalId, verificationStatus: "PENDING_REVIEW" }),
    MemorySync.aggregate([
      { $match: { hospitalId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    role === "ADMIN"
      ? Promise.resolve([])
      : MedicationIncident.find({ hospitalId }).sort({ createdAt: -1 }).limit(8),
  ]);

  const syncHealth = {};
  for (const row of syncCountsRaw) {
    syncHealth[row._id] = row.count;
  }

  return {
    patientCount,
    pendingReviewsCount,
    verifiedIncidentsCount,
    pendingDocumentsCount,
    syncHealth,
    recentIncidents: recentIncidents.map((i) => ({
      id: i.id,
      patientId: role === "SAFETY_REVIEWER" ? null : i.patientId,
      incidentType: i.incidentType,
      severity: i.severity,
      causalityStatus: i.causalityStatus,
      verificationStatus: i.verificationStatus,
      occurredAt: i.occurredAt,
      createdAt: i.createdAt,
    })),
  };
}
