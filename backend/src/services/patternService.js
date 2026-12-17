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
      "Aggregate signal for clinician/admin safety governance only; does not establish causality.",
      `Groups with fewer than ${minThreshold} verified cases are suppressed for privacy and statistical stability.`,
      "Denominator reflects registered active patients in this tenant and may reflect reporting bias.",
    ],
  };
}

export async function getDashboardMetrics({ hospitalId, role, userId = null }) {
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
      totalUsers,
      doctorsCount,
      pharmacistsCount,
      patientAccountsCount,
      pendingReconciliationCount,
      recentAdminAudits,
    ] = await Promise.all([
      User.countDocuments({ hospitalId }),
      User.countDocuments({ hospitalId, role: "DOCTOR", isActive: true }),
      User.countDocuments({ hospitalId, role: "PHARMACIST", isActive: true }),
      User.countDocuments({ hospitalId, role: "PATIENT", isActive: true }),
      User.countDocuments({ hospitalId, pendingRoleReconciliation: true }),
      AuditLog.find({ hospitalId }).sort({ occurredAt: -1 }).limit(10),
    ]);

    const pendingSyncCount =
      (syncHealth.PENDING || 0) +
      (syncHealth.RETRY || 0) +
      (syncHealth.RECONCILIATION_REQUIRED || 0);
    const failedSyncCount = syncHealth.FAILED || 0;

    return {
      role,
      patientCount,
      pendingReviewsCount,
      verifiedIncidentsCount,
      pendingDocumentsCount,
      syncHealth,
      totalUsers,
      doctorsCount,
      pharmacistsCount,
      patientAccountsCount,
      pendingReconciliationCount,
      pendingSyncCount,
      failedSyncCount,
      recentIncidents: [],
      recentAdminAudits: recentAdminAudits.map((a) => ({
        id: a.id,
        action: a.action,
        resourceType: a.resourceType,
        outcome: a.outcome,
        occurredAt: a.occurredAt,
      })),
    };
  }

  if (role === "PHARMACIST") {
    const [
      prescriptionsAwaitingReviewCount,
      recentlyUpdatedPrescriptionsCount,
      dosageModificationsCount,
      discontinuedPrescriptionsCount,
      recentIncidents,
      recentRxHistory,
    ] = await Promise.all([
      Prescription.countDocuments({ hospitalId, status: { $in: ["ACTIVE", "HELD"] } }),
      Prescription.countDocuments({
        hospitalId,
        version: { $gt: 1 },
      }),
      PrescriptionHistory.countDocuments({ hospitalId, changeType: "DOSE_CHANGED" }),
      Prescription.countDocuments({ hospitalId, status: "DISCONTINUED" }),
      MedicationIncident.find({ hospitalId, deletedAt: null })
        .sort({ createdAt: -1 })
        .limit(8),
      PrescriptionHistory.find({ hospitalId }).sort({ changedAt: -1 }).limit(8),
    ]);

    const medIds = Array.from(new Set(recentRxHistory.map((h) => h.medicationId)));
    const meds = await Medication.find({ _id: { $in: medIds } });
    const medMap = new Map(meds.map((m) => [m.id, m.genericName]));

    return {
      role,
      patientCount,
      pendingReviewsCount,
      verifiedIncidentsCount,
      pendingDocumentsCount,
      syncHealth,
      prescriptionsAwaitingReviewCount,
      recentlyUpdatedPrescriptionsCount,
      dosageModificationsCount,
      discontinuedPrescriptionsCount,
      recentIncidents: recentIncidents.map((i) => ({
        id: i.id,
        patientId: i.patientId,
        incidentType: i.incidentType,
        severity: i.severity,
        causalityStatus: i.causalityStatus,
        verificationStatus: i.verificationStatus,
        reportedSource: i.reportedSource,
        occurredAt: i.occurredAt,
        createdAt: i.createdAt,
      })),
      recentPrescriptionChanges: recentRxHistory.map((h) => ({
        id: h.id,
        prescriptionId: h.prescriptionId,
        patientId: h.patientId,
        medicationName: medMap.get(h.medicationId) || "Medication",
        changeType: h.changeType,
        dose: `${h.doseValue} ${h.doseUnit}`,
        status: h.status,
        changeReason: h.changeReason,
        changedAt: h.changedAt,
      })),
    };
  }

  // DOCTOR (default clinical dashboard)
  const [
    activeEncountersCount,
    prescriptionsIssuedCount,
    pendingMedicationReviewsCount,
    recentIncidents,
    recentEvents,
    recentAlerts,
  ] = await Promise.all([
    Encounter.countDocuments({ hospitalId, endedAt: null }),
    Prescription.countDocuments({ hospitalId }),
    MedicationReview.countDocuments({ hospitalId, disposition: "PENDING" }),
    MedicationIncident.find({ hospitalId, deletedAt: null })
      .sort({ createdAt: -1 })
      .limit(8),
    MedicationEvent.find({ hospitalId }).sort({ occurredAt: -1 }).limit(8),
    MedicationReview.find({
      hospitalId,
      ...(userId ? { clinicianId: userId } : {}),
    })
      .sort({ createdAt: -1 })
      .limit(5),
  ]);

  return {
    role,
    patientCount,
    pendingReviewsCount,
    verifiedIncidentsCount,
    pendingDocumentsCount,
    syncHealth,
    activeEncountersCount,
    prescriptionsIssuedCount,
    pendingMedicationReviewsCount,
    recentIncidents: recentIncidents.map((i) => ({
      id: i.id,
      patientId: i.patientId,
      incidentType: i.incidentType,
      severity: i.severity,
      causalityStatus: i.causalityStatus,
      verificationStatus: i.verificationStatus,
      reportedSource: i.reportedSource,
      occurredAt: i.occurredAt,
      createdAt: i.createdAt,
    })),
    recentEvents: recentEvents.map((e) => ({
      id: e.id,
      patientId: e.patientId,
      eventType: e.eventType,
      summary: e.summary,
      reportedSource: e.reportedSource,
      occurredAt: e.occurredAt,
    })),
    recentAlerts: recentAlerts.map((r) => ({
      id: r.id,
      patientId: r.patientId,
      medicationId: r.medicationId,
      retrievalStatus: r.retrievalStatus,
      alertCategory: r.alertCategory,
      disposition: r.disposition,
      summary: r.summary,
      createdAt: r.createdAt,
    })),
  };
}
