import { env } from "../config/env.js";
import {
  AuditLog,
  Document,
  Encounter,
  Intervention,
  Medication,
  MedicationEvent,
  MedicationIncident,
  MedicationReview,
  MemorySync,
  Patient,
  Prescription,
  PrescriptionHistory,
  User,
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
    deletedAt: null,
    verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
    createdAt: { $gte: since },
  };
  if (medicationId) {
    incidentFilter.medicationId = medicationId;
  }

  const [incidents, totalPatientsInTenant] = await Promise.all([
    MedicationIncident.find(incidentFilter),
    Patient.countDocuments({ hospitalId, deletedAt: null }),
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
      "Aggregate signal for administrative/safety governance review only; does not establish causality.",
      `Groups with fewer than ${minThreshold} verified cases are suppressed for privacy and statistical stability.`,
      "Denominator reflects active registered synthetic/tenant patients and may reflect reporting bias.",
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
  ] = await Promise.all([
    Patient.countDocuments({ hospitalId, deletedAt: null }),
    MedicationIncident.countDocuments({
      hospitalId,
      deletedAt: null,
      verificationStatus: { $in: ["DRAFT", "PENDING_REVIEW"] },
    }),
    MedicationIncident.countDocuments({
      hospitalId,
      deletedAt: null,
      verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
    }),
    Document.countDocuments({ hospitalId, verificationStatus: "PENDING_REVIEW" }),
    MemorySync.aggregate([
      { $match: { hospitalId } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  const syncHealth = {};
  for (const row of syncCountsRaw) {
    syncHealth[row._id] = row.count;
  }

  if (role === "ADMIN") {
    const [
      totalUsersCount,
      doctorsCount,
      pharmacistsCount,
      patientAccountsCount,
      pendingReconciliationCount,
      recentAdminActions,
    ] = await Promise.all([
      User.countDocuments({ hospitalId }),
      User.countDocuments({ hospitalId, role: "DOCTOR" }),
      User.countDocuments({ hospitalId, role: "PHARMACIST" }),
      User.countDocuments({ hospitalId, role: "PATIENT" }),
      User.countDocuments({ hospitalId, pendingRoleReconciliation: true }),
      AuditLog.find({ hospitalId }).sort({ occurredAt: -1 }).limit(10),
    ]);

    const pendingJobsCount =
      (syncHealth.PENDING || 0) +
      (syncHealth.RETRY || 0) +
      (syncHealth.RECONCILIATION_REQUIRED || 0) +
      (syncHealth.PROCESSING || 0);
    const failedJobsCount = syncHealth.FAILED || 0;

    return {
      role,
      patientCount,
      totalUsersCount,
      doctorsCount,
      pharmacistsCount,
      patientAccountsCount,
      pendingReconciliationCount,
      pendingReviewsCount,
      verifiedIncidentsCount,
      pendingDocumentsCount,
      syncHealth,
      pendingJobsCount,
      failedJobsCount,
      recentIncidents: [],
      recentAdminActions: recentAdminActions.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resourceType,
        resourceId: a.resourceId,
        outcome: a.outcome,
        occurredAt: a.occurredAt,
      })),
    };
  }

  if (role === "PHARMACIST") {
    const [
      pendingPrescriptionsCount,
      heldPrescriptionsCount,
      discontinuedPrescriptionsCount,
      dosageUpdatesCount,
      recentPrescriptions,
      recentIncidents,
    ] = await Promise.all([
      Prescription.countDocuments({ hospitalId, status: { $in: ["ACTIVE", "HELD"] } }),
      Prescription.countDocuments({ hospitalId, status: "HELD" }),
      Prescription.countDocuments({ hospitalId, status: "DISCONTINUED" }),
      PrescriptionHistory.countDocuments({ hospitalId, changeType: "DOSE_CHANGED" }),
      Prescription.find({ hospitalId }).sort({ startAt: -1 }).limit(8),
      MedicationIncident.find({ hospitalId, deletedAt: null }).sort({ createdAt: -1 }).limit(8),
    ]);

    const rxMedIds = Array.from(new Set(recentPrescriptions.map((p) => p.medicationId)));
    const rxPatientIds = Array.from(new Set(recentPrescriptions.map((p) => p.patientId).filter(Boolean)));
    const [rxMeds, rxPatients] = await Promise.all([
      Medication.find({ _id: { $in: rxMedIds } }),
      Patient.find({ _id: { $in: rxPatientIds }, deletedAt: null }),
    ]);
    const medMap = new Map(rxMeds.map((m) => [m.id, m.genericName]));
    const patMap = new Map(rxPatients.map((pt) => [pt.id, pt.patientCode]));

    return {
      role,
      patientCount,
      pendingPrescriptionsCount,
      heldPrescriptionsCount,
      discontinuedPrescriptionsCount,
      dosageUpdatesCount,
      pendingReviewsCount,
      verifiedIncidentsCount,
      pendingDocumentsCount,
      syncHealth,
      recentPrescriptions: recentPrescriptions.map((p) => ({
        id: p.id,
        patientId: p.patientId,
        patientCode: p.patientId ? patMap.get(p.patientId) || null : null,
        medicationName: medMap.get(p.medicationId) || "Medication",
        doseValue: p.doseValue,
        doseUnit: p.doseUnit,
        frequency: p.frequency,
        status: p.status,
        version: p.version,
        startAt: p.startAt,
      })),
      recentIncidents: recentIncidents.map((i) => ({
        id: i.id,
        patientId: i.patientId,
        incidentType: i.incidentType,
        severity: i.severity,
        causalityStatus: i.causalityStatus,
        verificationStatus: i.verificationStatus,
        occurredAt: i.occurredAt,
        createdAt: i.createdAt,
      })),
    };
  }

  // DOCTOR dashboard
  const [
    activeEncountersCount,
    prescriptionsIssuedCount,
    pendingMedicationReviewsCount,
    recentIncidents,
    recentEvents,
  ] = await Promise.all([
    Encounter.countDocuments({ hospitalId, endedAt: null }),
    Prescription.countDocuments({ hospitalId }),
    MedicationReview.countDocuments({ hospitalId, disposition: "PENDING" }),
    MedicationIncident.find({ hospitalId, deletedAt: null }).sort({ createdAt: -1 }).limit(8),
    MedicationEvent.find({ hospitalId }).sort({ occurredAt: -1, createdAt: -1 }).limit(8),
  ]);

  return {
    role,
    patientCount,
    activeEncountersCount,
    prescriptionsIssuedCount,
    pendingReviewsCount,
    pendingMedicationReviewsCount,
    verifiedIncidentsCount,
    pendingDocumentsCount,
    syncHealth,
    recentIncidents: recentIncidents.map((i) => ({
      id: i.id,
      patientId: i.patientId,
      incidentType: i.incidentType,
      severity: i.severity,
      causalityStatus: i.causalityStatus,
      verificationStatus: i.verificationStatus,
      occurredAt: i.occurredAt,
      createdAt: i.createdAt,
    })),
    recentActivity: recentEvents.map((e) => ({
      id: e.id,
      patientId: e.patientId,
      eventType: e.eventType,
      summary: e.summary,
      occurredAt: e.occurredAt,
    })),
  };
}
