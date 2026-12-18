import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v4 as uuidv4 } from "uuid";
import { env } from "../config/env.js";
import { patientBankId } from "../integrations/hindsightClient.js";
import { hashPassword } from "../middleware/auth.js";
import {
  Document,
  DocumentExtraction,
  Encounter,
  Hospital,
  Intervention,
  Medication,
  MedicationEvent,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  Outcome,
  Patient,
  PatientAllergy,
  Prescription,
  PrescriptionHistory,
  User,
} from "../models/index.js";

async function ensureSyncForVerifiedIncidents(hospitalId) {
  const verified = await MedicationIncident.find({
    hospitalId,
    verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
    deletedAt: null,
  });

  const getOrCreateBank = async (patientId) => {
    let bank = await MemoryBank.findOne({
      hospitalId,
      scope: "PATIENT",
      patientId,
    });
    if (!bank) {
      bank = await MemoryBank.create({
        hospitalId,
        scope: "PATIENT",
        patientId,
        hindsightBankRef: patientBankId(hospitalId, patientId),
        status: "ACTIVE",
      });
    }
    return bank;
  };

  let queued = 0;
  for (const inc of verified) {
    const bank = await getOrCreateBank(inc.patientId);
    const idempotencyKey = `${inc.id}:v${inc.version}:RETAIN_EXPERIENCE`;
    const existingSync = await MemorySync.findOne({ idempotencyKey });
    if (!existingSync) {
      await MemorySync.create({
        hospitalId,
        patientId: inc.patientId,
        incidentId: inc.id,
        entityType: "INCIDENT",
        entityId: inc.id,
        bankId: bank.id,
        eventType: "RETAIN_EXPERIENCE",
        idempotencyKey,
        status: "PENDING",
      });
      queued += 1;
    }
  }

  const verifiedAllergies = await PatientAllergy.find({
    hospitalId,
    verificationStatus: { $in: ["VERIFIED", "CORRECTED"] },
  });
  for (const allergy of verifiedAllergies) {
    const bank = await getOrCreateBank(allergy.patientId);
    const idempotencyKey = `allergy:${allergy.id}:v1:RETAIN_PATIENT_ALLERGY`;
    const existingSync = await MemorySync.findOne({ idempotencyKey });
    if (!existingSync) {
      await MemorySync.create({
        hospitalId,
        patientId: allergy.patientId,
        incidentId: null,
        entityType: "ALLERGY",
        entityId: allergy.id,
        bankId: bank.id,
        eventType: "RETAIN_PATIENT_ALLERGY",
        idempotencyKey,
        status: "PENDING",
      });
      queued += 1;
    }
  }

  const prescriptions = await Prescription.find({ hospitalId });
  for (const rx of prescriptions) {
    const bank = await getOrCreateBank(rx.patientId);
    const idempotencyKey = `prescription:${rx.id}:v${rx.version || 1}:RETAIN_PATIENT_PRESCRIPTION`;
    const existingSync = await MemorySync.findOne({ idempotencyKey });
    if (!existingSync) {
      await MemorySync.create({
        hospitalId,
        patientId: rx.patientId,
        incidentId: null,
        entityType: "PRESCRIPTION",
        entityId: rx.id,
        bankId: bank.id,
        eventType: "RETAIN_PATIENT_PRESCRIPTION",
        idempotencyKey,
        status: "PENDING",
      });
      queued += 1;
    }
  }

  return queued;
}

async function ensureSampleDocumentDraft(hospitalId, doctorId) {
  const existingDocCount = await Document.countDocuments({ hospitalId });
  if (existingDocCount > 0) {
    const existingDoc = await Document.findOne({ hospitalId });
    if (existingDoc) {
      const targetPath = path.join(env.uploadDir, path.basename(existingDoc.storageKey));
      const exists = await fs.access(targetPath).then(() => true).catch(() => false);
      if (!exists) {
        await fs.mkdir(env.uploadDir, { recursive: true });
        await fs.writeFile(
          targetPath,
          Buffer.from(
            "CLINICAL FOLLOW-UP NOTE (SYNTHETIC DEMO)\nPatient Code: P002\nMedication: Lisinopril 10 mg daily\nObservation: Suspected moderate persistent dry cough after 2 weeks of therapy.\nPlan: Medication held pending clinician review and potential ACE-inhibitor alternative.",
            "utf8"
          )
        );
      }
    }
    return;
  }

  const p2 = await Patient.findOne({ hospitalId, patientCode: "P002", deletedAt: null });
  const lisinopril = await Medication.findOne({ normalizedIngredient: "lisinopril" });
  if (!p2) return;

  const sampleText = [
    "CLINICAL FOLLOW-UP NOTE (SYNTHETIC DEMO)",
    "Patient Code: P002",
    "Medication: Lisinopril 10 mg daily",
    "Observation: Suspected moderate persistent dry cough after 2 weeks of therapy.",
    "Plan: Medication held pending clinician review and potential ACE-inhibitor alternative.",
  ].join("\n");

  await fs.mkdir(env.uploadDir, { recursive: true });
  const storageKey = `${uuidv4()}.txt`;
  const buf = Buffer.from(sampleText, "utf8");
  await fs.writeFile(path.join(env.uploadDir, storageKey), buf);
  const checksum = crypto.createHash("sha256").update(buf).digest("hex");

  const doc = await Document.create({
    hospitalId,
    patientId: p2.id,
    uploadedBy: doctorId,
    storageKey,
    fileName: "Synthetic_Followup_Note_P002.txt",
    mimeType: "text/plain",
    sizeBytes: buf.length,
    checksum,
    extractionStatus: "EXTRACTED",
    verificationStatus: "PENDING_REVIEW",
  });

  await DocumentExtraction.create({
    hospitalId,
    documentId: doc.id,
    modelName: "deterministic-clinical-extractor",
    promptVersion: "v2-delimited-guarded",
    status: "PENDING_REVIEW",
    extractedJson: {
      medicationId: lisinopril?.id || null,
      medicationLabel: "Lisinopril",
      normalizedIngredient: "lisinopril",
      incidentType: "ADVERSE_REACTION",
      severity: "MODERATE",
      causalityStatus: "SUSPECTED",
      description: "Suspected moderate persistent dry cough after 2 weeks of Lisinopril therapy.",
      suggestedIntervention: "Medication held pending clinician review",
      suggestedOutcome: null,
      provenance: {
        pageCount: 1,
        medicationLine: 3,
        incidentLine: 4,
        excerpt: sampleText.slice(0, 260),
      },
    },
    confidenceJson: {
      medication: 0.9,
      incidentType: 0.84,
      severity: 0.78,
      causalityStatus: 0.65,
    },
  });
}

export async function seedSyntheticDemoData() {
  let hospital = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
  if (hospital) {
    const doctor = await User.findOne({ hospitalId: hospital.id, role: "DOCTOR" });
    const p1 = await Patient.findOne({ hospitalId: hospital.id, patientCode: "P001", deletedAt: null });
    if (p1) {
      const existingPatientUser = await User.findOne({ hospitalId: hospital.id, patientId: p1.id });
      if (!existingPatientUser) {
        const passwordHash = await hashPassword("Pass@1234");
        await User.create({
          hospitalId: hospital.id,
          name: p1.displayName,
          email: "patient@medrecall.demo",
          passwordHash,
          role: "PATIENT",
          authProvider: "LOCAL",
          emailVerified: true,
          patientId: p1.id,
          isActive: true,
        });
      }
    }
    const queued = await ensureSyncForVerifiedIncidents(hospital.id);
    if (doctor) {
      await ensureSampleDocumentDraft(hospital.id, doctor.id);
    }
    return {
      seeded: false,
      hospitalId: hospital.id,
      queuedMissingSyncs: queued,
      message: "Demo data already exists",
    };
  }

  hospital = await Hospital.create({ name: "MedRecall Demo General Hospital" });
  const passwordHash = await hashPassword("Pass@1234");

  const [doctor, pharmacist] = await User.create([
    {
      hospitalId: hospital.id,
      name: "Dr. Asha Rao",
      email: "doctor@medrecall.demo",
      passwordHash,
      role: "DOCTOR",
      authProvider: "LOCAL",
      emailVerified: true,
    },
    {
      hospitalId: hospital.id,
      name: "PharmD Priya Nair",
      email: "pharmacist@medrecall.demo",
      passwordHash,
      role: "PHARMACIST",
      authProvider: "LOCAL",
      emailVerified: true,
    },
    {
      hospitalId: hospital.id,
      name: "Admin Arjun Verma",
      email: "admin@medrecall.demo",
      passwordHash,
      role: "ADMIN",
      authProvider: "LOCAL",
      emailVerified: true,
    },
  ]);

  const [amox, azithro, metformin, atorvastatin, lisinopril] = await Medication.create([
    {
      normalizedIngredient: "amoxicillin",
      genericName: "Amoxicillin",
      brandName: "Amoxil",
      strength: "500 mg",
      dosageForm: "Capsule",
      route: "ORAL",
    },
    {
      normalizedIngredient: "azithromycin",
      genericName: "Azithromycin",
      brandName: "Zithromax",
      strength: "500 mg",
      dosageForm: "Tablet",
      route: "ORAL",
    },
    {
      normalizedIngredient: "metformin",
      genericName: "Metformin",
      brandName: "Glucophage",
      strength: "500 mg",
      dosageForm: "Tablet",
      route: "ORAL",
    },
    {
      normalizedIngredient: "atorvastatin",
      genericName: "Atorvastatin",
      brandName: "Lipitor",
      strength: "20 mg",
      dosageForm: "Tablet",
      route: "ORAL",
    },
    {
      normalizedIngredient: "lisinopril",
      genericName: "Lisinopril",
      brandName: "Zestril",
      strength: "10 mg",
      dosageForm: "Tablet",
      route: "ORAL",
    },
  ]);

  const [p1, p2, p3, p4] = await Patient.create([
    {
      hospitalId: hospital.id,
      patientCode: "P001",
      displayName: "Synthetic Patient P001",
      dateOfBirth: new Date("1986-04-12T00:00:00Z"),
      gender: "Female",
      contactPhone: "+1 (555) 010-1001",
      contactEmail: "patient@medrecall.demo",
      address: "100 Synthetic Care Way, Demo District",
      emergencyContactName: "Rohan Rao (Synthetic)",
      emergencyContactPhone: "+1 (555) 010-1099",
      medicalHistorySummary:
        "Outpatient respiratory infection managed in Sep 2026; verified suspected maculopapular skin rash after Amoxicillin, resolved after switch to Azithromycin.",
      isSynthetic: true,
    },
    {
      hospitalId: hospital.id,
      patientCode: "P002",
      displayName: "Synthetic Patient P002",
      dateOfBirth: new Date("1978-09-23T00:00:00Z"),
      gender: "Male",
      isSynthetic: true,
    },
    {
      hospitalId: hospital.id,
      patientCode: "P003",
      displayName: "Synthetic Patient P003",
      dateOfBirth: new Date("1991-02-10T00:00:00Z"),
      isSynthetic: true,
    },
    {
      hospitalId: hospital.id,
      patientCode: "P004",
      displayName: "Synthetic Patient P004",
      dateOfBirth: new Date("1969-11-05T00:00:00Z"),
      isSynthetic: true,
    },
  ]);

  await User.create({
    hospitalId: hospital.id,
    name: p1.displayName,
    email: "patient@medrecall.demo",
    passwordHash,
    role: "PATIENT",
    authProvider: "LOCAL",
    emailVerified: true,
    patientId: p1.id,
    isActive: true,
  });

  // P001 complete medication experience (Amoxicillin -> rash -> switched to Azithromycin -> resolved)
  const enc1 = await Encounter.create({
    hospitalId: hospital.id,
    patientId: p1.id,
    clinicianId: doctor.id,
    department: "Outpatient Medicine",
    startedAt: new Date("2026-09-10T09:00:00Z"),
    endedAt: new Date("2026-09-10T09:45:00Z"),
  });

  const rx1 = await Prescription.create({
    hospitalId: hospital.id,
    patientId: p1.id,
    encounterId: enc1.id,
    medicationId: amox.id,
    prescriberId: doctor.id,
    doseValue: 500,
    doseUnit: "mg",
    frequency: "TID",
    route: "ORAL",
    status: "DISCONTINUED",
    discontinuationReason: "Generalized maculopapular skin rash after 24h",
    version: 2,
    startAt: new Date("2026-09-10T09:30:00Z"),
    endAt: new Date("2026-09-11T11:00:00Z"),
  });

  await PrescriptionHistory.create([
    {
      hospitalId: hospital.id,
      prescriptionId: rx1.id,
      patientId: p1.id,
      medicationId: amox.id,
      version: 1,
      changeType: "INITIATED",
      doseValue: 500,
      doseUnit: "mg",
      frequency: "TID",
      route: "ORAL",
      status: "ACTIVE",
      changeReason: "Outpatient respiratory infection",
      changedBy: doctor.id,
      changedAt: new Date("2026-09-10T09:30:00Z"),
    },
    {
      hospitalId: hospital.id,
      prescriptionId: rx1.id,
      patientId: p1.id,
      medicationId: amox.id,
      version: 2,
      changeType: "DISCONTINUED",
      doseValue: 500,
      doseUnit: "mg",
      frequency: "TID",
      route: "ORAL",
      status: "DISCONTINUED",
      changeReason: "Generalized maculopapular skin rash after 24h",
      changedBy: doctor.id,
      changedAt: new Date("2026-09-11T11:00:00Z"),
    },
  ]);

  const inc1 = await MedicationIncident.create({
    hospitalId: hospital.id,
    patientId: p1.id,
    encounterId: enc1.id,
    prescriptionId: rx1.id,
    medicationId: amox.id,
    incidentType: "ADVERSE_REACTION",
    description: "Generalized maculopapular skin rash documented 24h after Amoxicillin start",
    severity: "MODERATE",
    causalityStatus: "SUSPECTED",
    verificationStatus: "VERIFIED",
    reportedSource: "CLINICIAN",
    occurredAt: new Date("2026-09-11T10:00:00Z"),
    verifiedBy: pharmacist.id,
    verifiedAt: new Date("2026-09-11T12:00:00Z"),
  });

  await Intervention.create({
    hospitalId: hospital.id,
    incidentId: inc1.id,
    interventionType: "SWITCHED_MEDICATION",
    description: "Discontinued Amoxicillin and switched to Azithromycin 500 mg",
    alternativeMedicationId: azithro.id,
    performedBy: doctor.id,
    performedAt: new Date("2026-09-11T11:00:00Z"),
  });

  await Outcome.create([
    {
      hospitalId: hospital.id,
      incidentId: inc1.id,
      outcomeStatus: "IMPROVED",
      description: "Pruritus and rash noticeably fading within 48 hours",
      observedAt: new Date("2026-09-13T10:00:00Z"),
      verificationStatus: "VERIFIED",
      verifiedBy: doctor.id,
    },
    {
      hospitalId: hospital.id,
      incidentId: inc1.id,
      outcomeStatus: "RESOLVED",
      description: "Complete skin resolution at 5-day follow-up; tolerated Azithromycin",
      observedAt: new Date("2026-09-16T10:00:00Z"),
      verificationStatus: "VERIFIED",
      verifiedBy: doctor.id,
    },
  ]);

  await PatientAllergy.create({
    hospitalId: hospital.id,
    patientId: p1.id,
    medicationId: amox.id,
    normalizedIngredient: "amoxicillin",
    reactionDescription: "Suspected maculopapular skin rash",
    severity: "MODERATE",
    verificationStatus: "VERIFIED",
    recordedBy: pharmacist.id,
    recordedAt: new Date("2026-09-11T12:00:00Z"),
  });

  await MedicationEvent.create([
    {
      hospitalId: hospital.id,
      patientId: p1.id,
      encounterId: enc1.id,
      medicationId: amox.id,
      prescriptionId: rx1.id,
      eventType: "MEDICATION_INITIATED",
      summary: "Initiated Amoxicillin 500 mg TID (ORAL)",
      actorId: doctor.id,
      occurredAt: new Date("2026-09-10T09:30:00Z"),
    },
    {
      hospitalId: hospital.id,
      patientId: p1.id,
      encounterId: enc1.id,
      medicationId: amox.id,
      incidentId: inc1.id,
      eventType: "INCIDENT_REPORTED",
      summary: "ADVERSE_REACTION (SUSPECTED): Generalized maculopapular skin rash",
      actorId: doctor.id,
      occurredAt: new Date("2026-09-11T10:00:00Z"),
    },
    {
      hospitalId: hospital.id,
      patientId: p1.id,
      encounterId: enc1.id,
      medicationId: azithro.id,
      incidentId: inc1.id,
      eventType: "MEDICATION_REPLACED",
      summary: "Discontinued Amoxicillin and switched to Azithromycin 500 mg",
      actorId: doctor.id,
      occurredAt: new Date("2026-09-11T11:00:00Z"),
    },
    {
      hospitalId: hospital.id,
      patientId: p1.id,
      encounterId: enc1.id,
      medicationId: amox.id,
      incidentId: inc1.id,
      eventType: "OUTCOME_RECORDED",
      summary: "Outcome RESOLVED: Complete skin resolution at 5-day follow-up",
      actorId: doctor.id,
      occurredAt: new Date("2026-09-16T10:00:00Z"),
    },
  ]);

  // P002 Metformin history + pending Lisinopril incident
  const enc2 = await Encounter.create({
    hospitalId: hospital.id,
    patientId: p2.id,
    clinicianId: doctor.id,
    department: "Endocrinology",
    startedAt: new Date("2026-10-02T10:00:00Z"),
  });

  const rx2 = await Prescription.create({
    hospitalId: hospital.id,
    patientId: p2.id,
    encounterId: enc2.id,
    medicationId: metformin.id,
    prescriberId: doctor.id,
    doseValue: 500,
    doseUnit: "mg",
    frequency: "BID",
    route: "ORAL",
    status: "ACTIVE",
    version: 1,
    startAt: new Date("2026-10-02T10:15:00Z"),
  });

  await PrescriptionHistory.create({
    hospitalId: hospital.id,
    prescriptionId: rx2.id,
    patientId: p2.id,
    medicationId: metformin.id,
    version: 1,
    changeType: "INITIATED",
    doseValue: 500,
    doseUnit: "mg",
    frequency: "BID",
    route: "ORAL",
    status: "ACTIVE",
    changeReason: "Glycemic management",
    changedBy: doctor.id,
    changedAt: new Date("2026-10-02T10:15:00Z"),
  });

  const inc2 = await MedicationIncident.create({
    hospitalId: hospital.id,
    patientId: p2.id,
    encounterId: enc2.id,
    prescriptionId: rx2.id,
    medicationId: metformin.id,
    incidentType: "ADVERSE_REACTION",
    description: "Mild gastrointestinal upset documented after Metformin escalation",
    severity: "MILD",
    causalityStatus: "PROBABLE",
    verificationStatus: "VERIFIED",
    reportedSource: "CLINICIAN",
    occurredAt: new Date("2026-10-03T08:00:00Z"),
    verifiedBy: doctor.id,
    verifiedAt: new Date("2026-10-03T09:00:00Z"),
  });

  await Intervention.create({
    hospitalId: hospital.id,
    incidentId: inc2.id,
    interventionType: "DOSE_ADJUSTED",
    description: "Reduced dose and switched to extended-release schedule with meals",
    performedBy: doctor.id,
    performedAt: new Date("2026-10-03T10:00:00Z"),
  });

  await Outcome.create({
    hospitalId: hospital.id,
    incidentId: inc2.id,
    outcomeStatus: "IMPROVED",
    description: "GI symptoms improved on extended-release dosing with meals",
    observedAt: new Date("2026-10-10T10:00:00Z"),
    verificationStatus: "VERIFIED",
    verifiedBy: doctor.id,
  });

  await MedicationEvent.create([
    {
      hospitalId: hospital.id,
      patientId: p2.id,
      encounterId: enc2.id,
      medicationId: metformin.id,
      prescriptionId: rx2.id,
      eventType: "MEDICATION_INITIATED",
      summary: "Initiated Metformin 500 mg BID (ORAL)",
      actorId: doctor.id,
      occurredAt: new Date("2026-10-02T10:15:00Z"),
    },
    {
      hospitalId: hospital.id,
      patientId: p2.id,
      encounterId: enc2.id,
      medicationId: metformin.id,
      incidentId: inc2.id,
      eventType: "INCIDENT_VERIFIED",
      summary: "Verified Metformin GI upset with dose adjustment",
      actorId: doctor.id,
      occurredAt: new Date("2026-10-03T09:00:00Z"),
    },
  ]);

  // P003 & P004 verified Amoxicillin reactions so institutional pattern threshold (>=3) triggers
  for (const [patient, occurredAt] of [
    [p3, "2026-10-15T11:00:00Z"],
    [p4, "2026-11-04T14:00:00Z"],
  ]) {
    const enc = await Encounter.create({
      hospitalId: hospital.id,
      patientId: patient.id,
      clinicianId: doctor.id,
      department: "Urgent Care",
      startedAt: new Date(occurredAt),
    });
    const inc = await MedicationIncident.create({
      hospitalId: hospital.id,
      patientId: patient.id,
      encounterId: enc.id,
      medicationId: amox.id,
      incidentType: "ADVERSE_REACTION",
      description: "Suspected cutaneous rash after oral Amoxicillin course",
      severity: "MODERATE",
      causalityStatus: "SUSPECTED",
      verificationStatus: "VERIFIED",
      reportedSource: "CLINICIAN",
      occurredAt: new Date(occurredAt),
      verifiedBy: pharmacist.id,
      verifiedAt: new Date(occurredAt),
    });
    await Intervention.create({
      hospitalId: hospital.id,
      incidentId: inc.id,
      interventionType: "DISCONTINUED",
      description: "Discontinued Amoxicillin",
      performedBy: doctor.id,
      performedAt: new Date(occurredAt),
    });
  }

  // Pending unverified Lisinopril incident for pending review queue demo
  await MedicationIncident.create({
    hospitalId: hospital.id,
    patientId: p2.id,
    encounterId: enc2.id,
    medicationId: lisinopril.id,
    incidentType: "ADVERSE_REACTION",
    description: "Dry cough reported; pending clinician verification",
    severity: "MILD",
    causalityStatus: "SUSPECTED",
    verificationStatus: "PENDING_REVIEW",
    reportedSource: "PATIENT_REPORTED",
    occurredAt: new Date("2026-11-12T10:00:00Z"),
  });

  await ensureSyncForVerifiedIncidents(hospital.id);
  await ensureSampleDocumentDraft(hospital.id, doctor.id);

  void atorvastatin;

  return { seeded: true, hospitalId: hospital.id };
}
