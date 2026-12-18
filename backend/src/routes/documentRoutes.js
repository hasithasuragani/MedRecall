import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { env } from "../config/env.js";
import { assertTenantAccess, requireAuth, requireRoles } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  CAUSALITY_STATUSES,
  ClinicianReview,
  Document,
  DocumentExtraction,
  Encounter,
  INCIDENT_TYPES,
  Intervention,
  MedicationIncident,
  OUTCOME_STATUSES,
  Outcome,
  Patient,
  SEVERITIES,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { emitMedicationEvent } from "../services/eventService.js";
import {
  extractCandidateFields,
  extractTextFromBuffer,
  validateUploadedFile,
} from "../services/extractorService.js";
import { schedulePatientOverviewRefresh } from "../services/patientOverviewService.js";
import { enqueueIncidentSync } from "../workers/memorySyncWorker.js";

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

const approveSchema = z.object({
  decision: z.enum(["VERIFIED", "CORRECTED", "REJECTED"]),
  encounterId: z.string().uuid().optional().nullable(),
  medicationId: z.string().uuid().optional().nullable(),
  incidentType: z.enum(INCIDENT_TYPES).optional(),
  description: z.string().min(3).max(2000).optional(),
  severity: z.enum(SEVERITIES).optional(),
  causalityStatus: z.enum(CAUSALITY_STATUSES).optional(),
  occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
  notes: z.string().max(1000).optional().default(""),
  interventionDescription: z.string().max(1000).optional().nullable(),
  outcomeStatus: z.enum(OUTCOME_STATUSES).optional().nullable(),
  outcomeDescription: z.string().max(1000).optional().nullable(),
});

router.get(
  "/documents",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const activePatients = await Patient.find({
        hospitalId: req.user.hospitalId,
        deletedAt: null,
      }).select("_id");
      const activePatientIds = activePatients.map((p) => p.id);
      const filter = {
        hospitalId: req.user.hospitalId,
        patientId: { $in: activePatientIds },
      };
      if (req.query.patientId) {
        const requestedId = uuidSchema.parse(req.query.patientId);
        filter.patientId = activePatientIds.includes(requestedId) ? requestedId : "__none__";
      }
      const docs = await Document.find(filter).sort({ createdAt: -1 }).limit(50);
      res.json({ items: docs.map((d) => d.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/documents",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  uploadLimiter,
  upload.single("file"),
  async (req, res, next) => {
    try {
      const patientId = uuidSchema.parse(req.body?.patientId);
      const encounterId = req.body?.encounterId ? uuidSchema.parse(req.body.encounterId) : null;

      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      if (encounterId) {
        const encounter = await Encounter.findById(encounterId);
        if (!encounter || encounter.hospitalId !== req.user.hospitalId || encounter.patientId !== patient.id) {
          throw new ApiError(400, "INVALID_ENCOUNTER", "Encounter does not match patient and tenant");
        }
      }

      if (!req.file) {
        throw new ApiError(400, "FILE_REQUIRED", "A file must be uploaded");
      }

      const check = validateUploadedFile(req.file);
      if (!check.valid) {
        throw new ApiError(400, "INVALID_FILE", check.reason);
      }

      await fs.mkdir(env.uploadDir, { recursive: true });
      const storageKey = `${uuidv4()}.${check.kind}`;
      await fs.writeFile(path.join(env.uploadDir, storageKey), req.file.buffer);

      const checksum = crypto.createHash("sha256").update(req.file.buffer).digest("hex");

      const document = await Document.create({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        encounterId,
        uploadedBy: req.user.id,
        storageKey,
        fileName: path.basename(req.file.originalname).slice(0, 200),
        mimeType: check.mimeType,
        sizeBytes: req.file.buffer.length,
        checksum,
        extractionStatus: "PENDING",
        verificationStatus: "PENDING_REVIEW",
      });

      let extraction = null;
      try {
        const extractedText = await extractTextFromBuffer(check.kind, req.file.buffer);
        const candidate = await extractCandidateFields({
          rawText: extractedText.text,
          pageCount: extractedText.pageCount,
        });

        extraction = await DocumentExtraction.create({
          hospitalId: req.user.hospitalId,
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
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "DOCUMENT_UPLOADED",
        resourceType: "DOCUMENT",
        resourceId: document.id,
        outcome: "SUCCESS",
        metadata: { extractionStatus: document.extractionStatus },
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
  "/documents/:id/review",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const docId = uuidSchema.parse(req.params.id);
      const document = await Document.findById(docId);
      if (!document) {
        throw new ApiError(404, "NOT_FOUND", "Document not found");
      }
      await assertTenantAccess(req.user, document.hospitalId, "DOCUMENT", document.id);

      const patient = await Patient.findOne({ _id: document.patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Associated patient not found or archived");
      }

      const extraction = await DocumentExtraction.findOne({ documentId: document.id }).sort({
        createdAt: -1,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "DOCUMENT_ACCESSED",
        resourceType: "DOCUMENT",
        resourceId: document.id,
        outcome: "SUCCESS",
      });

      res.json({
        document: document.toJSON(),
        extraction: extraction ? extraction.toJSON() : null,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/documents/:id/file",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const docId = uuidSchema.parse(req.params.id);
      const document = await Document.findById(docId);
      if (!document) {
        throw new ApiError(404, "NOT_FOUND", "Document not found");
      }
      await assertTenantAccess(req.user, document.hospitalId, "DOCUMENT", document.id);

      const safeKey = path.basename(document.storageKey);
      const fullPath = path.join(env.uploadDir, safeKey);
      const bytes = await fs.readFile(fullPath).catch(() => null);
      if (!bytes) {
        throw new ApiError(404, "FILE_MISSING", "Stored document file not found");
      }

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "DOCUMENT_DOWNLOADED",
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
  "/documents/:id/approve",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const docId = uuidSchema.parse(req.params.id);
      const parsed = approveSchema.parse(req.body);

      const document = await Document.findById(docId);
      if (!document) {
        throw new ApiError(404, "NOT_FOUND", "Document not found");
      }
      await assertTenantAccess(req.user, document.hospitalId, "DOCUMENT", document.id);

      const patient = await Patient.findOne({ _id: document.patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Associated patient not found or archived");
      }

      const extraction = await DocumentExtraction.findOne({ documentId: document.id }).sort({
        createdAt: -1,
      });

      if (parsed.decision === "REJECTED") {
        document.verificationStatus = "REJECTED";
        await document.save();
        if (extraction) {
          extraction.status = "REJECTED";
          extraction.reviewedBy = req.user.id;
          extraction.reviewedAt = new Date();
          await extraction.save();
        }
        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "DOCUMENT_EXTRACTION_REJECTED",
          resourceType: "DOCUMENT",
          resourceId: document.id,
          outcome: "SUCCESS",
        });
        return res.json({
          document: document.toJSON(),
          extraction: extraction ? extraction.toJSON() : null,
          incident: null,
          memorySyncStatus: "NOT_ELIGIBLE",
        });
      }

      const targetEncounterId = parsed.encounterId || document.encounterId;
      let encounter = targetEncounterId ? await Encounter.findById(targetEncounterId) : null;
      if (
        encounter &&
        (encounter.hospitalId !== req.user.hospitalId || encounter.patientId !== document.patientId)
      ) {
        throw new ApiError(400, "INVALID_ENCOUNTER", "Encounter does not match document patient");
      }
      if (!encounter) {
        encounter = await Encounter.create({
          hospitalId: req.user.hospitalId,
          patientId: document.patientId,
          clinicianId: req.user.id,
          department: "Document Review",
          startedAt: new Date(),
        });
      }

      const draft = extraction?.extractedJson || {};
      const incident = await MedicationIncident.create({
        hospitalId: req.user.hospitalId,
        patientId: document.patientId,
        encounterId: encounter.id,
        medicationId: parsed.medicationId ?? draft.medicationId ?? null,
        sourceDocumentId: document.id,
        incidentType: parsed.incidentType || draft.incidentType || "OTHER",
        description: (parsed.description || draft.description || "Verified from clinical document").trim(),
        severity: parsed.severity || draft.severity || "UNKNOWN",
        causalityStatus: parsed.causalityStatus || draft.causalityStatus || "SUSPECTED",
        verificationStatus: parsed.decision,
        occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : new Date(),
        verifiedBy: req.user.id,
        verifiedAt: new Date(),
      });

      if (parsed.interventionDescription) {
        await Intervention.create({
          hospitalId: req.user.hospitalId,
          incidentId: incident.id,
          interventionType: "OTHER",
          description: parsed.interventionDescription.trim(),
          performedBy: req.user.id,
          performedAt: new Date(),
        });
      }

      if (parsed.outcomeDescription) {
        await Outcome.create({
          hospitalId: req.user.hospitalId,
          incidentId: incident.id,
          outcomeStatus: parsed.outcomeStatus || "UNKNOWN",
          description: parsed.outcomeDescription.trim(),
          observedAt: new Date(),
          verificationStatus: "VERIFIED",
          verifiedBy: req.user.id,
        });
      }

      await ClinicianReview.create({
        hospitalId: req.user.hospitalId,
        incidentId: incident.id,
        reviewerId: req.user.id,
        decision: parsed.decision,
        notes: parsed.notes,
      });

      document.verificationStatus = parsed.decision;
      await document.save();

      if (extraction) {
        extraction.status = parsed.decision;
        extraction.reviewedBy = req.user.id;
        extraction.reviewedAt = new Date();
        await extraction.save();
      }

      const sync = await enqueueIncidentSync({
        incident,
        eventType: "RETAIN_EXPERIENCE",
        syncStatus: "PENDING",
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "DOCUMENT_EXTRACTION_APPROVED",
        resourceType: "DOCUMENT",
        resourceId: document.id,
        outcome: "SUCCESS",
        metadata: { incidentId: incident.id, decision: parsed.decision },
      });

      await emitMedicationEvent({
        hospitalId: req.user.hospitalId,
        patientId: document.patientId,
        encounterId: encounter.id,
        medicationId: incident.medicationId,
        incidentId: incident.id,
        eventType: parsed.decision === "CORRECTED" ? "INCIDENT_CORRECTED" : "INCIDENT_VERIFIED",
        summary: `Approved document extraction (${document.fileName}): ${incident.description}`,
        reportedSource: "DOCUMENT_EXTRACTED",
        actorId: req.user.id,
        occurredAt: incident.occurredAt,
      });

      schedulePatientOverviewRefresh({
        hospitalId: req.user.hospitalId,
        patientId: document.patientId,
        triggeredBy: "DOCUMENT_APPROVED",
      });

      return res.json({
        document: document.toJSON(),
        extraction: extraction ? extraction.toJSON() : null,
        incident: incident.toJSON(),
        memorySyncStatus: sync.status,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
