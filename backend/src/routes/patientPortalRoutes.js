import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  assertPatientOwnership,
  assertTenantAccess,
  hashToken,
  requireAuth,
  requireLinkedPatient,
  requireRoles,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  ClinicianReview,
  Document,
  DocumentExtraction,
  Encounter,
  Hospital,
  INCIDENT_TYPES,
  Intervention,
  Medication,
  MedicationEvent,
  MedicationIncident,
  Outcome,
  Patient,
  PatientAllergy,
  PatientLinkToken,
  Prescription,
  SEVERITIES,
  User,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { emitMedicationEvent } from "../services/eventService.js";
import {
  extractCandidateFields,
  extractTextFromBuffer,
  validateUploadedFile,
} from "../services/extractorService.js";
import { normalizeMedicationName } from "../services/medNormalizer.js";

const router = express.Router();
const uuidSchema = z.string().uuid();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.uploadMaxBytes + 1024 },
});

const patientUploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many upload requests; try again shortly"));
  },
});

const patientLinkLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many patient linking attempts; try again shortly"));
  },
});

const onboardingSchema = z.object({
  displayName: z.string().min(2).max(200),
  dateOfBirth: z
    .string()
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional()
    .nullable(),
  gender: z.string().max(60).optional().nullable(),
  contactPhone: z.string().max(40).optional().nullable(),
  contactEmail: z.string().email().optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  emergencyContactName: z.string().max(150).optional().nullable(),
  emergencyContactPhone: z.string().max(40).optional().nullable(),
});

const linkRecordSchema = z.object({
  token: z.string().min(16).max(256),
});

const reportExperienceSchema = z.object({
  medicationId: z.string().uuid().optional().nullable(),
  medicationName: z.string().min(2).max(160).optional().nullable(),
  incidentType: z.enum(INCIDENT_TYPES).optional().default("ADVERSE_REACTION"),
  description: z.string().min(3).max(2000),
  severity: z.enum(SEVERITIES).optional().default("UNKNOWN"),
  occurredAt: z
    .string()
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional()
    .nullable(),
});

async function loadOwnedPatient(reqUser) {
  const patient = await Patient.findOne({ _id: reqUser.patientId, deletedAt: null });
  if (!patient) {
    throw new ApiError(404, "NOT_FOUND", "Linked patient record not found");
  }
  await assertTenantAccess(reqUser, patient.hospitalId, "PATIENT", patient.id);
  await assertPatientOwnership(reqUser, patient.id, "PATIENT", patient.id);
  return patient;
}

async function storeAndExtractPatientDocument({ user, patientId, file }) {
  const check = validateUploadedFile(file);
  if (!check.valid) {
    throw new ApiError(400, "INVALID_FILE", check.reason);
  }

  await fs.mkdir(env.uploadDir, { recursive: true });
  const storageKey = `${uuidv4()}.${check.kind}`;
  await fs.writeFile(path.join(env.uploadDir, storageKey), file.buffer);
  const checksum = crypto.createHash("sha256").update(file.buffer).digest("hex");

  const document = await Document.create({
    hospitalId: user.hospitalId,
    patientId,
    encounterId: null,
    uploadedBy: user.id,
    storageKey,
    fileName: path.basename(file.originalname).slice(0, 200),
    mimeType: check.mimeType,
    sizeBytes: file.buffer.length,
    checksum,
    extractionStatus: "PENDING",
    verificationStatus: "PENDING_REVIEW",
  });

  let extraction = null;
  try {
    const extractedText = await extractTextFromBuffer(check.kind, file.buffer);
    const candidate = await extractCandidateFields({
      rawText: extractedText.text,
      pageCount: extractedText.pageCount,
    });

    extraction = await DocumentExtraction.create({
      hospitalId: user.hospitalId,
      documentId: document.id,
      extractedJson: candidate.extractedJson,
      modelName: candidate.modelName,
      promptVersion: candidate.promptVersion,
      confidenceJson: candidate.confidenceJson,
      status: "PENDING_REVIEW",
    });

    document.extractionStatus = "EXTRACTED";
    await document.save();
  } catch {
    document.extractionStatus = "FAILED";
    await document.save();
  }

  await recordAudit({
    hospitalId: user.hospitalId,
    actorId: user.id,
    action: "PATIENT_DOCUMENT_UPLOADED",
    resourceType: "DOCUMENT",
    resourceId: document.id,
    outcome: "SUCCESS",
    metadata: { extractionStatus: document.extractionStatus },
  });

  return { document, extraction };
}

router.get("/patient/me", requireAuth, requireRoles("PATIENT"), async (req, res, next) => {
  try {
    const [user, hospital] = await Promise.all([
      User.findById(req.user.id),
      Hospital.findById(req.user.hospitalId),
    ]);
    if (!user) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }

    const patient = user.patientId
      ? await Patient.findOne({ _id: user.patientId, hospitalId: user.hospitalId, deletedAt: null })
      : null;

    res.json({
      needsOnboarding: !patient,
      hospital: hospital ? { id: hospital.id, name: hospital.name } : null,
      patient: patient ? patient.toJSON() : null,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/patient/onboarding", requireAuth, requireRoles("PATIENT"), patientLinkLimiter, async (req, res, next) => {
  try {
    const parsed = onboardingSchema.parse(req.body);
    const user = await User.findById(req.user.id);
    if (!user) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }
    if (user.patientId) {
      throw new ApiError(409, "ALREADY_LINKED", "This account is already linked to a patient record");
    }

    const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
    const patient = await Patient.create({
      hospitalId: user.hospitalId,
      patientCode: `PT-${suffix}`,
      displayName: parsed.displayName.trim(),
      dateOfBirth: parsed.dateOfBirth ? new Date(parsed.dateOfBirth) : null,
      gender: parsed.gender ? parsed.gender.trim() : null,
      contactPhone: parsed.contactPhone ? parsed.contactPhone.trim() : null,
      contactEmail: parsed.contactEmail ? parsed.contactEmail.trim().toLowerCase() : user.email,
      address: parsed.address ? parsed.address.trim() : null,
      emergencyContactName: parsed.emergencyContactName ? parsed.emergencyContactName.trim() : null,
      emergencyContactPhone: parsed.emergencyContactPhone ? parsed.emergencyContactPhone.trim() : null,
      isSynthetic: true,
    });

    user.patientId = patient.id;
    user.name = patient.displayName;
    await user.save();

    await recordAudit({
      hospitalId: user.hospitalId,
      actorId: user.id,
      action: "PATIENT_SELF_ONBOARDED",
      resourceType: "PATIENT",
      resourceId: patient.id,
      outcome: "SUCCESS",
    });

    res.status(201).json({
      patient: patient.toJSON(),
      patientId: patient.id,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/patient/link-record", requireAuth, requireRoles("PATIENT"), patientLinkLimiter, async (req, res, next) => {
  try {
    const parsed = linkRecordSchema.parse(req.body);
    const user = await User.findById(req.user.id);
    if (!user) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }
    if (user.patientId) {
      throw new ApiError(409, "ALREADY_LINKED", "This account is already linked to a patient record");
    }

    const tokenHash = hashToken(parsed.token.trim());
    const linkToken = await PatientLinkToken.findOne({ tokenHash });
    if (
      !linkToken ||
      linkToken.hospitalId !== user.hospitalId ||
      linkToken.usedAt ||
      linkToken.revokedAt ||
      linkToken.expiresAt <= new Date()
    ) {
      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "PATIENT_LINK_TOKEN_REJECTED",
        resourceType: "PATIENT_LINK_TOKEN",
        resourceId: linkToken?.id || null,
        outcome: "DENIED",
      });
      throw new ApiError(403, "INVALID_LINK_TOKEN", "Invalid, expired, or already used patient link token");
    }

    if (linkToken.allowedEmail && linkToken.allowedEmail !== user.email) {
      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "PATIENT_LINK_EMAIL_MISMATCH",
        resourceType: "PATIENT_LINK_TOKEN",
        resourceId: linkToken.id,
        outcome: "DENIED",
      });
      throw new ApiError(403, "LINK_EMAIL_MISMATCH", "This invitation token is restricted to a different email");
    }

    const existingOwner = await User.findOne({ patientId: linkToken.patientId });
    if (existingOwner && existingOwner.id !== user.id) {
      throw new ApiError(409, "PATIENT_ALREADY_CLAIMED", "This patient record is already linked to another user");
    }

    const patient = await Patient.findOne({
      _id: linkToken.patientId,
      hospitalId: user.hospitalId,
      deletedAt: null,
    });
    if (!patient) {
      throw new ApiError(404, "NOT_FOUND", "Target patient record is unavailable");
    }

    // Consume token atomically
    const consumed = await PatientLinkToken.findOneAndUpdate(
      { _id: linkToken.id, usedAt: null, revokedAt: null },
      { $set: { usedAt: new Date(), usedByUserId: user.id } },
      { new: true }
    );
    if (!consumed) {
      throw new ApiError(409, "INVALID_LINK_TOKEN", "Link token was already redeemed");
    }

    user.patientId = patient.id;
    try {
      await user.save();
    } catch (saveErr) {
      await PatientLinkToken.updateOne(
        { _id: consumed.id, usedByUserId: user.id },
        { $set: { usedAt: null, usedByUserId: null } }
      );
      throw saveErr;
    }

    await recordAudit({
      hospitalId: user.hospitalId,
      actorId: user.id,
      action: "PATIENT_RECORD_LINKED",
      resourceType: "PATIENT",
      resourceId: patient.id,
      outcome: "SUCCESS",
      metadata: { tokenId: linkToken.id },
    });

    res.json({ patient: patient.toJSON(), patientId: patient.id });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/patient/dashboard",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const [hospital, prescriptions, allergiesCount, incidentsCount, recentEvents] = await Promise.all([
        Hospital.findById(patient.hospitalId),
        Prescription.find({ hospitalId: patient.hospitalId, patientId: patient.id }),
        PatientAllergy.countDocuments({ hospitalId: patient.hospitalId, patientId: patient.id }),
        MedicationIncident.countDocuments({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
          deletedAt: null,
        }),
        MedicationEvent.find({ hospitalId: patient.hospitalId, patientId: patient.id })
          .sort({ occurredAt: -1, createdAt: -1 })
          .limit(8),
      ]);

      const activeMedicationsCount = prescriptions.filter((p) => p.status === "ACTIVE").length;

      res.json({
        patient: patient.toJSON(),
        hospital: hospital ? { id: hospital.id, name: hospital.name } : null,
        activeMedicationsCount,
        totalPrescriptionsCount: prescriptions.length,
        allergiesCount,
        incidentsCount,
        recentActivity: recentEvents.map((e) => e.toJSON()),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/profile",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const hospital = await Hospital.findById(patient.hospitalId);
      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_PROFILE_VIEWED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });
      res.json({
        patient: patient.toJSON(),
        hospital: hospital ? { id: hospital.id, name: hospital.name } : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/prescriptions",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const prescriptions = await Prescription.find({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
      }).sort({ startAt: -1 });

      const medIds = Array.from(new Set(prescriptions.map((p) => p.medicationId)));
      const prescriberIds = Array.from(new Set(prescriptions.map((p) => p.prescriberId).filter(Boolean)));
      const [meds, prescribers] = await Promise.all([
        Medication.find({ _id: { $in: medIds } }),
        User.find({ _id: { $in: prescriberIds } }).select("name role"),
      ]);

      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));
      const prescriberMap = new Map(prescribers.map((u) => [u.id, { id: u.id, name: u.name, role: u.role }]));

      res.json({
        items: prescriptions.map((p) => ({
          ...p.toJSON(),
          medication: medMap.get(p.medicationId) || null,
          prescriber: p.prescriberId ? prescriberMap.get(p.prescriberId) || null : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/allergies",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const items = await PatientAllergy.find({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
      }).sort({ recordedAt: -1 });
      res.json({ items: items.map((a) => a.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/timeline",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const encounters = await Encounter.find({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
      }).sort({ startedAt: -1 });

      const encounterIds = encounters.map((e) => e.id);
      const [prescriptions, incidents, documents, events, allergies] = await Promise.all([
        Prescription.find({
          hospitalId: patient.hospitalId,
          encounterId: { $in: encounterIds },
        }).sort({ startAt: -1 }),
        MedicationIncident.find({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
          deletedAt: null,
        }).sort({ occurredAt: -1, createdAt: -1 }),
        Document.find({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
        }).sort({ createdAt: -1 }),
        MedicationEvent.find({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
        })
          .sort({ occurredAt: -1, createdAt: -1 })
          .limit(100),
        PatientAllergy.find({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
        }).sort({ recordedAt: -1 }),
      ]);

      const incidentIds = incidents.map((i) => i.id);
      const [interventions, outcomes, reviews] = await Promise.all([
        Intervention.find({ incidentId: { $in: incidentIds } }).sort({ performedAt: 1 }),
        Outcome.find({ incidentId: { $in: incidentIds } }).sort({ observedAt: 1 }),
        ClinicianReview.find({ incidentId: { $in: incidentIds } }).sort({ reviewedAt: -1 }),
      ]);

      const medIds = new Set();
      for (const p of prescriptions) medIds.add(p.medicationId);
      for (const i of incidents) if (i.medicationId) medIds.add(i.medicationId);
      for (const iv of interventions) {
        if (iv.alternativeMedicationId) medIds.add(iv.alternativeMedicationId);
      }

      const medications = await Medication.find({ _id: { $in: Array.from(medIds) } });
      const medMap = new Map(medsToEntries(medications));

      const grouped = (list) => {
        const map = new Map();
        for (const item of list) {
          const arr = map.get(item.incidentId) || [];
          arr.push(item.toJSON());
          map.set(item.incidentId, arr);
        }
        return map;
      };

      const ivMap = grouped(interventions);
      const outMap = grouped(outcomes);
      const revMap = grouped(reviews);

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_OWN_TIMELINE_VIEWED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });

      res.json({
        patient: patient.toJSON(),
        encounters: encounters.map((e) => e.toJSON()),
        prescriptions: prescriptions.map((p) => ({
          ...p.toJSON(),
          medication: medMap.get(p.medicationId) || null,
        })),
        incidents: incidents.map((i) => ({
          ...i.toJSON(),
          medication: i.medicationId ? medMap.get(i.medicationId) || null : null,
          interventions: (ivMap.get(i.id) || []).map((iv) => ({
            ...iv,
            alternativeMedication: iv.alternativeMedicationId
              ? medMap.get(iv.alternativeMedicationId) || null
              : null,
          })),
          outcomes: outMap.get(i.id) || [],
          reviews: revMap.get(i.id) || [],
          memorySyncStatus: "PATIENT_VIEW",
        })),
        documents: documents.map((d) => d.toJSON()),
        events: events.map((e) => e.toJSON()),
        allergies: allergies.map((a) => a.toJSON()),
      });
    } catch (err) {
      next(err);
    }
  }
);

function medsToEntries(medications) {
  return medications.map((m) => [m.id, m.toJSON()]);
}

router.get(
  "/patient/medications",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (_req, res, next) => {
    try {
      const items = await Medication.find({}).sort({ genericName: 1 }).limit(100);
      res.json({ items: items.map((m) => m.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/documents",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const docs = await Document.find({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
      })
        .sort({ createdAt: -1 })
        .limit(50);
      res.json({ items: docs.map((d) => d.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/patient/documents",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  patientUploadLimiter,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      if (!req.file) {
        throw new ApiError(400, "FILE_REQUIRED", "A file must be uploaded");
      }

      const { document, extraction } = await storeAndExtractPatientDocument({
        user: req.user,
        patientId: patient.id,
        file: req.file,
      });

      res.status(201).json({
        document: document.toJSON(),
        extraction: extraction ? extraction.toJSON() : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient/documents/:id/file",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const docId = uuidSchema.parse(req.params.id);
      const document = await Document.findById(docId);
      if (!document) {
        throw new ApiError(404, "NOT_FOUND", "Document not found");
      }
      await assertTenantAccess(req.user, document.hospitalId, "DOCUMENT", document.id);
      await assertPatientOwnership(req.user, document.patientId, "DOCUMENT", document.id);

      const safeKey = path.basename(document.storageKey);
      const fullPath = path.join(env.uploadDir, safeKey);
      const bytes = await fs.readFile(fullPath).catch(() => null);
      if (!bytes) {
        throw new ApiError(404, "FILE_MISSING", "Stored document file not found");
      }

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_DOCUMENT_DOWNLOADED",
        resourceType: "DOCUMENT",
        resourceId: document.id,
        outcome: "SUCCESS",
      });

      res.setHeader("Content-Type", document.mimeType);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="${document.fileName.replace(/["\r\n]/g, "_")}"`
      );
      res.send(bytes);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/patient/experiences",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  patientUploadLimiter,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const patient = await loadOwnedPatient(req.user);
      const parsed = reportExperienceSchema.parse(req.body);

      let medication = null;
      if (parsed.medicationId) {
        medication = await Medication.findById(parsed.medicationId);
        if (!medication) {
          throw new ApiError(404, "NOT_FOUND", "Medication not found");
        }
      } else if (parsed.medicationName) {
        const norm = normalizeMedicationName(parsed.medicationName);
        medication = await Medication.findOne({
          $or: [
            { normalizedIngredient: norm },
            { genericName: new RegExp(`^${parsed.medicationName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
          ],
        });
      }

      let sourceDocument = null;
      if (req.file) {
        const stored = await storeAndExtractPatientDocument({
          user: req.user,
          patientId: patient.id,
          file: req.file,
        });
        sourceDocument = stored.document;
      }

      // Find or create a patient-reported encounter for linking the incident
      let encounter = await Encounter.findOne({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
      }).sort({ startedAt: -1 });
      if (!encounter) {
        encounter = await Encounter.create({
          hospitalId: patient.hospitalId,
          patientId: patient.id,
          clinicianId: null,
          encounterOrigin: "PATIENT_SELF_REPORT",
          department: "Patient Portal Self-Report",
          startedAt: parsed.occurredAt ? new Date(parsed.occurredAt) : new Date(),
        });
      }

      const medTextPrefix =
        !medication && parsed.medicationName ? `[Reported medication: ${parsed.medicationName.trim()}] ` : "";

      // Enforce clinical safety invariant: patient-reported incidents are NEVER VERIFIED or CONFIRMED
      const incident = await MedicationIncident.create({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        medicationId: medication ? medication.id : null,
        sourceDocumentId: sourceDocument ? sourceDocument.id : null,
        incidentType: parsed.incidentType,
        description: `${medTextPrefix}${parsed.description.trim()}`,
        severity: parsed.severity,
        causalityStatus: "UNASSESSED",
        verificationStatus: "PENDING_REVIEW",
        reportedSource: "PATIENT_REPORTED",
        occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : new Date(),
      });

      await emitMedicationEvent({
        hospitalId: patient.hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        medicationId: incident.medicationId,
        incidentId: incident.id,
        eventType: "INCIDENT_REPORTED",
        summary: `Patient-reported ${incident.incidentType}: ${incident.description}`,
        reportedSource: "PATIENT_REPORTED",
        actorId: req.user.id,
        occurredAt: incident.occurredAt,
      });

      await recordAudit({
        hospitalId: patient.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_EXPERIENCE_REPORTED",
        resourceType: "MEDICATION_INCIDENT",
        resourceId: incident.id,
        outcome: "SUCCESS",
        metadata: {
          reportedSource: "PATIENT_REPORTED",
          verificationStatus: "PENDING_REVIEW",
          hasDocument: Boolean(sourceDocument),
        },
      });

      res.status(201).json({
        incident: incident.toJSON(),
        document: sourceDocument ? sourceDocument.toJSON() : null,
        memorySyncStatus: "NOT_ELIGIBLE",
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;

