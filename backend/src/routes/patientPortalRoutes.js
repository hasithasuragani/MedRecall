import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { env } from "../config/env.js";
import { PERMISSIONS } from "../config/permissions.js";
import {
  assertPatientSelfAccess,
  formatAuthUser,
  requireAuth,
  requireLinkedPatient,
  requirePermissions,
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
  MedicationIncident,
  Outcome,
  PatientAllergy,
  Prescription,
  PrescriptionHistory,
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
import { resolveMedicationIdentity } from "../services/medNormalizer.js";
import { redeemPatientLinkTokenForUser } from "../services/patientLinkService.js";

const router = express.Router();
const uuidSchema = z.string().uuid();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.uploadMaxBytes + 1024 },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many upload requests; try again shortly"));
  },
});

const linkSchema = z.object({
  linkToken: z.string().min(4).max(64),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

const updateContactProfileSchema = z.object({
  contactPhone: z.string().max(40).optional().nullable(),
  contactEmail: z.string().email().optional().nullable().or(z.literal("")),
  address: z.string().max(300).optional().nullable(),
  emergencyContact: z.string().max(200).optional().nullable(),
});

const reportExperienceSchema = z.object({
  medicationId: z.string().uuid().optional().nullable(),
  medicationName: z.string().min(2).max(160),
  incidentType: z.enum(INCIDENT_TYPES).optional().default("ADVERSE_REACTION"),
  description: z.string().min(3).max(2000),
  severity: z.enum(SEVERITIES).optional().default("UNKNOWN"),
  approximateDate: z
    .string()
    .datetime({ offset: true })
    .or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .optional()
    .nullable(),
});

router.post(
  "/patient-portal/link",
  requireAuth,
  requireRoles("PATIENT"),
  requirePermissions(PERMISSIONS.PATIENT_PORTAL_LINK),
  async (req, res, next) => {
    try {
      const parsed = linkSchema.parse(req.body);
      const user = await User.findById(req.user.id);
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

      const { patient } = await redeemPatientLinkTokenForUser({
        rawToken: parsed.linkToken,
        user,
        dateOfBirth: parsed.dateOfBirth || null,
      });

      const hospital = await Hospital.findById(patient.hospitalId);
      res.json({
        user: formatAuthUser(user, hospital?.name || null),
        patient: patient.toJSON(),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/dashboard",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = req.linkedPatient;
      const hospitalId = req.user.hospitalId;

      const [hospital, prescriptions, allergies, incidents, encounters, documents] =
        await Promise.all([
          Hospital.findById(hospitalId),
          Prescription.find({ hospitalId, patientId: patient.id }).sort({ startAt: -1 }),
          PatientAllergy.find({ hospitalId, patientId: patient.id }).sort({ recordedAt: -1 }),
          MedicationIncident.find({
            hospitalId,
            patientId: patient.id,
            deletedAt: null,
          }).sort({ occurredAt: -1, createdAt: -1 }),
          Encounter.find({ hospitalId, patientId: patient.id })
            .sort({ startedAt: -1 })
            .limit(5),
          Document.find({ hospitalId, patientId: patient.id }),
        ]);

      const medIds = Array.from(new Set(prescriptions.map((p) => p.medicationId)));
      const clinicianIds = Array.from(new Set(encounters.map((e) => e.clinicianId)));
      const [meds, clinicians] = await Promise.all([
        Medication.find({ _id: { $in: medIds } }),
        User.find({ _id: { $in: clinicianIds } }).select("name role"),
      ]);
      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));
      const clinicianMap = new Map(clinicians.map((c) => [c.id, c.name]));

      const activePrescriptions = prescriptions.filter((p) => p.status === "ACTIVE");

      res.json({
        patient: {
          id: patient.id,
          patientCode: patient.patientCode,
          displayName: patient.displayName,
          dateOfBirth: patient.dateOfBirth,
          gender: patient.gender || null,
          bloodGroup: patient.bloodGroup || null,
          contactPhone: patient.contactPhone || null,
          contactEmail: patient.contactEmail || req.user.email,
          emergencyContact: patient.emergencyContact || null,
          hospitalName: hospital?.name || null,
        },
        counts: {
          totalPrescriptions: prescriptions.length,
          activeMedications: activePrescriptions.length,
          documentedAllergies: allergies.length,
          recordedIncidents: incidents.length,
          uploadedDocuments: documents.length,
          pendingReviewDocuments: documents.filter((d) => d.verificationStatus === "PENDING_REVIEW")
            .length,
        },
        activePrescriptions: activePrescriptions.slice(0, 6).map((p) => ({
          ...p.toJSON(),
          medication: medMap.get(p.medicationId) || null,
        })),
        recentEncounters: encounters.map((e) => ({
          id: e.id,
          department: e.department || "General Consultation",
          startedAt: e.startedAt,
          endedAt: e.endedAt,
          clinicianName: clinicianMap.get(e.clinicianId) || null,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/profile",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = req.linkedPatient;
      const [hospital, allergies] = await Promise.all([
        Hospital.findById(req.user.hospitalId),
        PatientAllergy.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
        }).sort({ recordedAt: -1 }),
      ]);

      res.json({
        patient: {
          id: patient.id,
          patientCode: patient.patientCode,
          displayName: patient.displayName,
          dateOfBirth: patient.dateOfBirth,
          gender: patient.gender || null,
          bloodGroup: patient.bloodGroup || null,
          contactPhone: patient.contactPhone || null,
          contactEmail: patient.contactEmail || req.user.email,
          address: patient.address || null,
          emergencyContact: patient.emergencyContact || null,
          medicalHistorySummary: patient.medicalHistorySummary || null,
        },
        hospital: hospital ? { id: hospital.id, name: hospital.name } : null,
        allergies: allergies.map((a) => a.toJSON()),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/patient-portal/profile",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  requirePermissions(PERMISSIONS.PATIENT_PORTAL_PROFILE_UPDATE),
  async (req, res, next) => {
    try {
      const parsed = updateContactProfileSchema.parse(req.body);
      const patient = req.linkedPatient;

      if (parsed.contactPhone !== undefined) {
        patient.contactPhone = parsed.contactPhone ? parsed.contactPhone.trim() : null;
      }
      if (parsed.contactEmail !== undefined) {
        patient.contactEmail = parsed.contactEmail ? parsed.contactEmail.trim().toLowerCase() : null;
      }
      if (parsed.address !== undefined) {
        patient.address = parsed.address ? parsed.address.trim() : null;
      }
      if (parsed.emergencyContact !== undefined) {
        patient.emergencyContact = parsed.emergencyContact ? parsed.emergencyContact.trim() : null;
      }

      await patient.save();

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_CONTACT_PROFILE_UPDATED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });

      res.json({
        patient: patient.toJSON(),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/medications",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const patient = req.linkedPatient;
      const hospitalId = req.user.hospitalId;

      const prescriptions = await Prescription.find({
        hospitalId,
        patientId: patient.id,
      }).sort({ startAt: -1 });

      const medIds = Array.from(new Set(prescriptions.map((p) => p.medicationId)));
      const prescriberIds = Array.from(
        new Set(prescriptions.map((p) => p.prescriberId).filter(Boolean))
      );

      const [meds, prescribers] = await Promise.all([
        Medication.find({ _id: { $in: medIds } }),
        User.find({ _id: { $in: prescriberIds } }).select("name role"),
      ]);

      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));
      const prescriberMap = new Map(prescribers.map((u) => [u.id, u.name]));

      const items = prescriptions.map((p) => ({
        ...p.toJSON(),
        medication: medMap.get(p.medicationId) || null,
        prescribingDoctor: p.prescriberId ? prescriberMap.get(p.prescriberId) || null : null,
      }));

      res.json({
        items,
        active: items.filter((i) => i.status === "ACTIVE" || i.status === "HELD"),
        discontinued: items.filter((i) => i.status === "DISCONTINUED"),
        historical: items.filter((i) => i.status === "COMPLETED"),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/allergies",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const items = await PatientAllergy.find({
        hospitalId: req.user.hospitalId,
        patientId: req.linkedPatient.id,
      }).sort({ recordedAt: -1 });

      res.json({ items: items.map((a) => a.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/timeline",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const hospitalId = req.user.hospitalId;
      const patientId = req.linkedPatient.id;

      const [rxHistory, incidents] = await Promise.all([
        PrescriptionHistory.find({ hospitalId, patientId }).sort({ changedAt: -1 }),
        MedicationIncident.find({ hospitalId, patientId, deletedAt: null }).sort({
          occurredAt: -1,
          createdAt: -1,
        }),
      ]);

      const incidentIds = incidents.map((i) => i.id);
      const [interventions, outcomes, reviews] = await Promise.all([
        Intervention.find({ incidentId: { $in: incidentIds } }).sort({ performedAt: -1 }),
        Outcome.find({ incidentId: { $in: incidentIds } }).sort({ observedAt: -1 }),
        ClinicianReview.find({ incidentId: { $in: incidentIds } }).sort({ reviewedAt: -1 }),
      ]);

      const medIds = new Set();
      for (const h of rxHistory) medIds.add(h.medicationId);
      for (const i of incidents) if (i.medicationId) medIds.add(i.medicationId);
      for (const iv of interventions) {
        if (iv.alternativeMedicationId) medIds.add(iv.alternativeMedicationId);
      }

      const meds = await Medication.find({ _id: { $in: Array.from(medIds) } });
      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));

      const timeline = [];

      for (const h of rxHistory) {
        const med = medMap.get(h.medicationId);
        const medLabel = med ? med.genericName : "Medication";
        const kindMap = {
          INITIATED: "MEDICATION_PRESCRIBED",
          DOSE_CHANGED: "DOSAGE_CHANGED",
          STATUS_CHANGED: "PRESCRIPTION_STATUS_CHANGED",
          DISCONTINUED: "MEDICATION_DISCONTINUED",
        };
        timeline.push({
          id: `rx-${h.id}`,
          kind: kindMap[h.changeType] || "MEDICATION_PRESCRIBED",
          date: h.changedAt,
          title: `${medLabel} — ${h.changeType.replace("_", " ")}`,
          description: `${h.doseValue} ${h.doseUnit} ${h.frequency} (${h.route})${h.changeReason ? ` • ${h.changeReason}` : ""}`,
          medicationName: medLabel,
          verificationStatus: "VERIFIED",
          reportedSource: "CLINICIAN",
        });
      }

      const incidentMap = new Map(incidents.map((i) => [i.id, i]));

      for (const inc of incidents) {
        const med = inc.medicationId ? medMap.get(inc.medicationId) : null;
        timeline.push({
          id: `inc-${inc.id}`,
          kind: "MEDICATION_INCIDENT",
          date: inc.occurredAt || inc.createdAt,
          title: `${med ? med.genericName : "Medication"} — ${inc.incidentType.replace(/_/g, " ")}`,
          description: inc.description,
          medicationName: med?.genericName || null,
          severity: inc.severity,
          causalityStatus: inc.causalityStatus,
          verificationStatus: inc.verificationStatus,
          reportedSource: inc.reportedSource,
        });
      }

      for (const iv of interventions) {
        const inc = incidentMap.get(iv.incidentId);
        const altMed = iv.alternativeMedicationId ? medMap.get(iv.alternativeMedicationId) : null;
        timeline.push({
          id: `iv-${iv.id}`,
          kind: "CLINICAL_INTERVENTION",
          date: iv.performedAt,
          title: `Intervention: ${iv.interventionType.replace(/_/g, " ")}`,
          description: `${iv.description}${altMed ? ` (Alternative: ${altMed.genericName})` : ""}`,
          medicationName: altMed?.genericName || null,
          verificationStatus: inc?.verificationStatus || "VERIFIED",
          reportedSource: "CLINICIAN",
        });
      }

      for (const o of outcomes) {
        timeline.push({
          id: `out-${o.id}`,
          kind: "DOCUMENTED_OUTCOME",
          date: o.observedAt,
          title: `Outcome: ${o.outcomeStatus.replace(/_/g, " ")}`,
          description: o.description,
          verificationStatus: o.verificationStatus,
          reportedSource: "CLINICIAN",
        });
      }

      for (const rev of reviews) {
        const inc = incidentMap.get(rev.incidentId);
        timeline.push({
          id: `rev-${rev.id}`,
          kind: "CLINICIAN_REVIEW",
          date: rev.reviewedAt,
          title: `Clinician ${rev.decision.toLowerCase()} record`,
          description: rev.notes || `Incident marked ${rev.decision}`,
          verificationStatus: rev.decision,
          reportedSource: "CLINICIAN",
          causalityStatus: inc?.causalityStatus,
        });
      }

      timeline.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      res.json({ timeline });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/experiences",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const incidents = await MedicationIncident.find({
        hospitalId: req.user.hospitalId,
        patientId: req.linkedPatient.id,
        deletedAt: null,
      }).sort({ occurredAt: -1, createdAt: -1 });

      const medIds = Array.from(new Set(incidents.map((i) => i.medicationId).filter(Boolean)));
      const meds = await Medication.find({ _id: { $in: medIds } });
      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));

      res.json({
        items: incidents.map((inc) => ({
          id: inc.id,
          incidentType: inc.incidentType,
          description: inc.description,
          severity: inc.severity,
          causalityStatus: inc.causalityStatus,
          verificationStatus: inc.verificationStatus,
          reportedSource: inc.reportedSource,
          occurredAt: inc.occurredAt || inc.createdAt,
          sourceDocumentId: inc.sourceDocumentId,
          medication: inc.medicationId ? medMap.get(inc.medicationId) || null : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/patient-portal/experiences",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  requirePermissions(PERMISSIONS.PATIENT_PORTAL_EXPERIENCE_REPORT),
  uploadLimiter,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const parsed = reportExperienceSchema.parse({
        medicationId: req.body?.medicationId || null,
        medicationName: req.body?.medicationName,
        incidentType: req.body?.incidentType || "ADVERSE_REACTION",
        description: req.body?.description,
        severity: req.body?.severity || "UNKNOWN",
        approximateDate: req.body?.approximateDate || null,
      });

      const patient = req.linkedPatient;
      const hospitalId = req.user.hospitalId;

      let resolvedMedId = parsed.medicationId || null;
      if (!resolvedMedId) {
        const identity = await resolveMedicationIdentity(parsed.medicationName);
        if (identity.matchedCatalogIds.length > 0) {
          resolvedMedId = identity.matchedCatalogIds[0];
        }
      } else {
        const exists = await Medication.findById(resolvedMedId);
        if (!exists) resolvedMedId = null;
      }

      let attachedDoc = null;
      if (req.file) {
        const check = validateUploadedFile(req.file);
        if (!check.valid) {
          throw new ApiError(400, "INVALID_FILE", check.reason);
        }
        await fs.mkdir(env.uploadDir, { recursive: true });
        const storageKey = `${uuidv4()}.${check.kind}`;
        await fs.writeFile(path.join(env.uploadDir, storageKey), req.file.buffer);
        const checksum = crypto.createHash("sha256").update(req.file.buffer).digest("hex");

        attachedDoc = await Document.create({
          hospitalId,
          patientId: patient.id,
          uploadedBy: req.user.id,
          storageKey,
          fileName: path.basename(req.file.originalname).slice(0, 200),
          mimeType: check.mimeType,
          sizeBytes: req.file.buffer.length,
          checksum,
          extractionStatus: "PENDING",
          verificationStatus: "PENDING_REVIEW",
        });

        try {
          const extractedText = await extractTextFromBuffer(check.kind, req.file.buffer);
          const candidate = await extractCandidateFields({
            rawText: extractedText.text,
            pageCount: extractedText.pageCount,
          });
          await DocumentExtraction.create({
            hospitalId,
            documentId: attachedDoc.id,
            extractedJson: candidate.extractedJson,
            modelName: candidate.modelName,
            promptVersion: candidate.promptVersion,
            confidenceJson: candidate.confidenceJson,
            status: "PENDING_REVIEW",
          });
          attachedDoc.extractionStatus = "EXTRACTED";
          await attachedDoc.save();
        } catch {
          attachedDoc.extractionStatus = "FAILED";
          await attachedDoc.save();
        }
      }

      let encounter = await Encounter.findOne({ hospitalId, patientId: patient.id }).sort({
        startedAt: -1,
      });
      if (!encounter) {
        encounter = await Encounter.create({
          hospitalId,
          patientId: patient.id,
          clinicianId: req.user.id,
          department: "Patient Self-Report",
          startedAt: parsed.approximateDate ? new Date(parsed.approximateDate) : new Date(),
        });
      }

      const fullDescription = resolvedMedId
        ? parsed.description.trim()
        : `[Reported medication: ${parsed.medicationName.trim()}] ${parsed.description.trim()}`;

      // Hard clinical invariant: patient submissions are ALWAYS unverified PATIENT_REPORTED & never CONFIRMED
      const incident = await MedicationIncident.create({
        hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        medicationId: resolvedMedId,
        sourceDocumentId: attachedDoc?.id || null,
        incidentType: parsed.incidentType,
        description: fullDescription,
        severity: parsed.severity,
        causalityStatus: "SUSPECTED",
        verificationStatus: "PENDING_REVIEW",
        reportedSource: "PATIENT_REPORTED",
        occurredAt: parsed.approximateDate ? new Date(parsed.approximateDate) : new Date(),
      });

      await emitMedicationEvent({
        hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        medicationId: resolvedMedId,
        incidentId: incident.id,
        eventType: "INCIDENT_REPORTED",
        summary: `Patient-reported ${incident.incidentType}: ${incident.description}`,
        reportedSource: "PATIENT_REPORTED",
        actorId: req.user.id,
        occurredAt: incident.occurredAt,
      });

      await recordAudit({
        hospitalId,
        actorId: req.user.id,
        action: "PATIENT_EXPERIENCE_REPORTED",
        resourceType: "MEDICATION_INCIDENT",
        resourceId: incident.id,
        outcome: "SUCCESS",
        metadata: { hasAttachment: Boolean(attachedDoc) },
      });

      res.status(201).json({
        incident: {
          id: incident.id,
          incidentType: incident.incidentType,
          description: incident.description,
          severity: incident.severity,
          causalityStatus: incident.causalityStatus,
          verificationStatus: incident.verificationStatus,
          reportedSource: incident.reportedSource,
          occurredAt: incident.occurredAt,
          sourceDocumentId: incident.sourceDocumentId,
        },
        document: attachedDoc
          ? {
              id: attachedDoc.id,
              fileName: attachedDoc.fileName,
              extractionStatus: attachedDoc.extractionStatus,
              verificationStatus: attachedDoc.verificationStatus,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/documents",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const docs = await Document.find({
        hospitalId: req.user.hospitalId,
        patientId: req.linkedPatient.id,
      }).sort({ createdAt: -1 });

      res.json({
        items: docs.map((d) => ({
          id: d.id,
          fileName: d.fileName,
          mimeType: d.mimeType,
          sizeBytes: d.sizeBytes,
          extractionStatus: d.extractionStatus,
          verificationStatus: d.verificationStatus,
          createdAt: d.createdAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/patient-portal/documents",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  requirePermissions(PERMISSIONS.PATIENT_PORTAL_DOCUMENT_UPLOAD),
  uploadLimiter,
  upload.single("file"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new ApiError(400, "FILE_REQUIRED", "A file must be uploaded");
      }

      const check = validateUploadedFile(req.file);
      if (!check.valid) {
        throw new ApiError(400, "INVALID_FILE", check.reason);
      }

      const patient = req.linkedPatient;
      const hospitalId = req.user.hospitalId;

      await fs.mkdir(env.uploadDir, { recursive: true });
      const storageKey = `${uuidv4()}.${check.kind}`;
      await fs.writeFile(path.join(env.uploadDir, storageKey), req.file.buffer);
      const checksum = crypto.createHash("sha256").update(req.file.buffer).digest("hex");

      const document = await Document.create({
        hospitalId,
        patientId: patient.id,
        uploadedBy: req.user.id,
        storageKey,
        fileName: path.basename(req.file.originalname).slice(0, 200),
        mimeType: check.mimeType,
        sizeBytes: req.file.buffer.length,
        checksum,
        extractionStatus: "PENDING",
        verificationStatus: "PENDING_REVIEW",
      });

      try {
        const extractedText = await extractTextFromBuffer(check.kind, req.file.buffer);
        const candidate = await extractCandidateFields({
          rawText: extractedText.text,
          pageCount: extractedText.pageCount,
        });
        await DocumentExtraction.create({
          hospitalId,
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
        hospitalId,
        actorId: req.user.id,
        action: "PATIENT_DOCUMENT_UPLOADED",
        resourceType: "DOCUMENT",
        resourceId: document.id,
        outcome: "SUCCESS",
        metadata: { extractionStatus: document.extractionStatus },
      });

      res.status(201).json({
        document: {
          id: document.id,
          fileName: document.fileName,
          mimeType: document.mimeType,
          sizeBytes: document.sizeBytes,
          extractionStatus: document.extractionStatus,
          verificationStatus: document.verificationStatus,
          createdAt: document.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patient-portal/documents/:id/file",
  requireAuth,
  requireRoles("PATIENT"),
  requireLinkedPatient,
  async (req, res, next) => {
    try {
      const docId = uuidSchema.parse(req.params.id);
      const document = await Document.findById(docId);
      if (!document || document.hospitalId !== req.user.hospitalId) {
        throw new ApiError(404, "NOT_FOUND", "Document not found");
      }
      await assertPatientSelfAccess(req.user, document.patientId, "DOCUMENT", document.id);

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

export default router;

