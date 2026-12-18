import {
  ClinicianReview,
  Document,
  DocumentExtraction,
  Encounter,
  Intervention,
  Medication,
  MedicationEvent,
  MedicationIncident,
  MedicationReview,
  MemorySync,
  Outcome,
  Patient,
  PatientAllergy,
  Prescription,
  User,
} from "../models/index.js";

function computeAgeYears(dateOfBirth) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const mDiff = now.getUTCMonth() - dob.getUTCMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function classifyAuthorityTier({ verificationStatus, reportedSource, verifierRole = null }) {
  if (verificationStatus === "VERIFIED" || verificationStatus === "CORRECTED") {
    if (reportedSource === "DOCUMENT_EXTRACTED") return "CLINICIAN_REVIEWED_DOCUMENT";
    if (verifierRole === "PHARMACIST" || reportedSource === "PHARMACIST") {
      return "PHARMACIST_VERIFIED";
    }
    return "CLINICIAN_VERIFIED";
  }
  if (reportedSource === "PATIENT_REPORTED") return "PATIENT_REPORTED_UNVERIFIED";
  if (reportedSource === "DOCUMENT_EXTRACTED") return "DOCUMENT_EXTRACTED_PENDING";
  return "CLINICIAN_DRAFT";
}

function extractConditionSignals(summaryText) {
  if (!summaryText || !String(summaryText).trim()) return [];
  const fragments = String(summaryText)
    .split(/[.;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4 && s.length <= 220);
  return fragments.slice(0, 12).map((text, idx) => ({
    id: `cond_${idx + 1}`,
    label: text,
    source: "PATIENT_PROFILE_SUMMARY",
    verificationStatus: "CLINICIAN_RECORDED",
  }));
}

/**
 * Assemble authoritative structured longitudinal patient context from MongoDB.
 * Excludes soft-deleted patients/incidents and distinguishes verified vs pending records.
 */
export async function assemblePatientContext({ hospitalId, patientId }) {
  const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
  if (!patient) return { notFound: "PATIENT" };
  if (patient.hospitalId !== hospitalId) {
    return { forbiddenTenant: patient.hospitalId, resourceType: "PATIENT", resourceId: patient.id };
  }

  const [
    encounters,
    prescriptions,
    allergies,
    incidents,
    documents,
    events,
    priorReviews,
  ] = await Promise.all([
    Encounter.find({ hospitalId, patientId: patient.id }).sort({ startedAt: -1 }),
    Prescription.find({ hospitalId, patientId: patient.id }).sort({ startAt: -1 }),
    PatientAllergy.find({
      hospitalId,
      patientId: patient.id,
      verificationStatus: { $ne: "REJECTED" },
    }).sort({ recordedAt: -1 }),
    MedicationIncident.find({
      hospitalId,
      patientId: patient.id,
      deletedAt: null,
      verificationStatus: { $ne: "REJECTED" },
    }).sort({ occurredAt: -1, createdAt: -1 }),
    Document.find({ hospitalId, patientId: patient.id }).sort({ createdAt: -1 }),
    MedicationEvent.find({ hospitalId, patientId: patient.id })
      .sort({ occurredAt: -1, createdAt: -1 })
      .limit(100),
    MedicationReview.find({ hospitalId, patientId: patient.id })
      .sort({ createdAt: -1 })
      .limit(20),
  ]);

  const incidentIds = incidents.map((i) => i.id);
  const docIds = documents.map((d) => d.id);
  const medIds = new Set();
  const userIds = new Set();

  for (const rx of prescriptions) {
    if (rx.medicationId) medIds.add(rx.medicationId);
    if (rx.prescriberId) userIds.add(rx.prescriberId);
  }
  for (const al of allergies) {
    if (al.medicationId) medIds.add(al.medicationId);
    if (al.recordedBy) userIds.add(al.recordedBy);
  }
  for (const inc of incidents) {
    if (inc.medicationId) medIds.add(inc.medicationId);
    if (inc.verifiedBy) userIds.add(inc.verifiedBy);
  }

  const [interventions, outcomes, reviews, extractions, syncJobs] = await Promise.all([
    incidentIds.length
      ? Intervention.find({ incidentId: { $in: incidentIds } }).sort({ performedAt: 1 })
      : [],
    incidentIds.length
      ? Outcome.find({ incidentId: { $in: incidentIds } }).sort({ observedAt: 1 })
      : [],
    incidentIds.length
      ? ClinicianReview.find({ incidentId: { $in: incidentIds } }).sort({ reviewedAt: -1 })
      : [],
    docIds.length
      ? DocumentExtraction.find({ documentId: { $in: docIds } }).sort({ createdAt: -1 })
      : [],
    MemorySync.find({ hospitalId, $or: [{ patientId: patient.id }, { incidentId: { $in: incidentIds } }] })
      .sort({ createdAt: -1 })
      .limit(50),
  ]);

  for (const iv of interventions) {
    if (iv.alternativeMedicationId) medIds.add(iv.alternativeMedicationId);
    if (iv.performedBy) userIds.add(iv.performedBy);
  }
  for (const mrev of priorReviews) {
    if (mrev.medicationId) medIds.add(mrev.medicationId);
  }

  const [medications, users] = await Promise.all([
    medIds.size ? Medication.find({ _id: { $in: Array.from(medIds) } }) : [],
    userIds.size ? User.find({ _id: { $in: Array.from(userIds) } }).select("id name role") : [],
  ]);

  const medMap = new Map(medications.map((m) => [m.id, m.toJSON()]));
  const userMap = new Map(users.map((u) => [u.id, { id: u.id, name: u.name, role: u.role }]));

  const groupBy = (list, key) => {
    const map = new Map();
    for (const item of list) {
      const k = item[key];
      const arr = map.get(k) || [];
      arr.push(item.toJSON ? item.toJSON() : item);
      map.set(k, arr);
    }
    return map;
  };

  const ivByIncident = groupBy(interventions, "incidentId");
  const outByIncident = groupBy(outcomes, "incidentId");
  const revByIncident = groupBy(reviews, "incidentId");
  const extByDoc = groupBy(extractions, "documentId");

  const mappedPrescriptions = prescriptions.map((rx) => ({
    ...rx.toJSON(),
    medication: medMap.get(rx.medicationId) || null,
    prescriber: userMap.get(rx.prescriberId) || null,
    authorityTier: "CLINICIAN_VERIFIED",
  }));
  const activePrescriptions = mappedPrescriptions.filter((rx) => rx.status === "ACTIVE");
  const previousPrescriptions = mappedPrescriptions.filter((rx) => rx.status !== "ACTIVE");

  const mappedAllergies = allergies.map((a) => {
    const recorder = a.recordedBy ? userMap.get(a.recordedBy) : null;
    const isVerified = ["VERIFIED", "CORRECTED"].includes(a.verificationStatus);
    return {
      ...a.toJSON(),
      medication: a.medicationId ? medMap.get(a.medicationId) || null : null,
      recordedByUser: recorder,
      authorityTier: isVerified
        ? recorder?.role === "PHARMACIST"
          ? "PHARMACIST_VERIFIED"
          : "CLINICIAN_VERIFIED"
        : "PENDING_VERIFICATION",
    };
  });

  const mappedIncidents = incidents.map((inc) => {
    const verifier = inc.verifiedBy ? userMap.get(inc.verifiedBy) : null;
    const incIvs = (ivByIncident.get(inc.id) || []).map((iv) => ({
      ...iv,
      alternativeMedication: iv.alternativeMedicationId
        ? medMap.get(iv.alternativeMedicationId) || null
        : null,
    }));
    const incOuts = outByIncident.get(inc.id) || [];
    const incRevs = revByIncident.get(inc.id) || [];
    return {
      ...inc.toJSON(),
      medication: inc.medicationId ? medMap.get(inc.medicationId) || null : null,
      interventions: incIvs,
      outcomes: incOuts,
      reviews: incRevs,
      verifier,
      authorityTier: classifyAuthorityTier({
        verificationStatus: inc.verificationStatus,
        reportedSource: inc.reportedSource,
        verifierRole: verifier?.role || null,
      }),
    };
  });

  const verifiedIncidents = mappedIncidents.filter((i) =>
    ["VERIFIED", "CORRECTED"].includes(i.verificationStatus)
  );
  const pendingPatientReports = mappedIncidents.filter(
    (i) =>
      ["DRAFT", "PENDING_REVIEW"].includes(i.verificationStatus) &&
      i.reportedSource === "PATIENT_REPORTED"
  );
  const pendingOtherIncidents = mappedIncidents.filter(
    (i) =>
      ["DRAFT", "PENDING_REVIEW"].includes(i.verificationStatus) &&
      i.reportedSource !== "PATIENT_REPORTED"
  );

  const approvedDocuments = documents
    .filter((d) => ["VERIFIED", "CORRECTED"].includes(d.verificationStatus))
    .map((d) => ({
      ...d.toJSON(),
      latestExtraction: (extByDoc.get(d.id) || [])[0] || null,
      authorityTier: "CLINICIAN_REVIEWED_DOCUMENT",
    }));

  const pendingDocuments = documents
    .filter((d) => d.verificationStatus === "PENDING_REVIEW")
    .map((d) => ({
      ...d.toJSON(),
      latestExtraction: (extByDoc.get(d.id) || [])[0] || null,
      authorityTier: "DOCUMENT_EXTRACTED_PENDING",
    }));

  // Missing or uncertain clinical context detection (explicitly avoid treating absence as negative)
  const ageYears = computeAgeYears(patient.dateOfBirth);
  const missingInformation = [];
  if (ageYears === null) {
    missingInformation.push({
      field: "dateOfBirth",
      message: "Patient date of birth / age is not recorded; age-related dosing and pediatric/geriatric precautions cannot be fully evaluated.",
    });
  }
  if (!patient.gender) {
    missingInformation.push({
      field: "gender",
      message: "Biological sex / gender is not recorded; sex- or pregnancy-specific label sections cannot be targeted.",
    });
  }
  if (!patient.medicalHistorySummary || !patient.medicalHistorySummary.trim()) {
    missingInformation.push({
      field: "medicalHistorySummary",
      message: "No recorded medical conditions or medical history summary on file.",
    });
  }
  if (allergies.length === 0) {
    missingInformation.push({
      field: "allergies",
      message: "No allergy records on file. Absence of a recorded allergy does not confirm the patient has no allergies.",
    });
  }
  missingInformation.push({
    field: "organFunction",
    message: "Renal (eGFR/creatinine), hepatic function, and pregnancy/lactation labs are not structured in MedRecall unless noted in free-text clinical notes.",
  });
  if (pendingPatientReports.length > 0 || pendingDocuments.length > 0) {
    missingInformation.push({
      field: "unverifiedReports",
      message: `${pendingPatientReports.length} patient-reported experience(s) and ${pendingDocuments.length} document extraction(s) are awaiting clinician verification.`,
    });
  }
  const verifiedWithoutOutcome = verifiedIncidents.filter(
    (inc) => !inc.outcomes || inc.outcomes.length === 0
  );
  if (verifiedWithoutOutcome.length > 0) {
    missingInformation.push({
      field: "followUpOutcomes",
      message: `${verifiedWithoutOutcome.length} verified incident(s) have no documented follow-up outcome.`,
    });
  }

  return {
    assembledAt: new Date().toISOString(),
    patient: {
      ...patient.toJSON(),
      ageYears,
    },
    demographics: {
      patientCode: patient.patientCode,
      displayName: patient.displayName,
      dateOfBirth: patient.dateOfBirth,
      ageYears,
      gender: patient.gender || null,
      hasMedicalHistorySummary: Boolean(patient.medicalHistorySummary?.trim()),
    },
    conditions: extractConditionSignals(patient.medicalHistorySummary),
    medicalHistorySummary: patient.medicalHistorySummary || null,
    allergies: mappedAllergies,
    verifiedAllergies: mappedAllergies.filter((a) =>
      ["VERIFIED", "CORRECTED"].includes(a.verificationStatus)
    ),
    pendingAllergies: mappedAllergies.filter((a) =>
      ["DRAFT", "PENDING_REVIEW"].includes(a.verificationStatus)
    ),
    activePrescriptions,
    previousPrescriptions,
    allPrescriptions: mappedPrescriptions,
    encounters: encounters.map((e) => e.toJSON()),
    verifiedIncidents,
    pendingPatientReports,
    pendingOtherIncidents,
    approvedDocuments,
    pendingDocuments,
    medicationEvents: events.map((e) => e.toJSON()),
    priorReviews: priorReviews.map((r) => ({
      ...r.toJSON(),
      medication: medMap.get(r.medicationId) || null,
    })),
    memorySyncJobs: syncJobs.map((s) => s.toJSON()),
    missingInformation,
  };
}
