import express from "express";
import { z } from "zod";
import { HindsightGateway } from "../integrations/hindsightClient.js";
import { assertTenantAccess, requireAuth, requireRoles } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  ALLERGY_SEVERITIES,
  ClinicianReview,
  Document,
  Encounter,
  Intervention,
  MEDICATION_EVENT_TYPES,
  Medication,
  MedicationEvent,
  MedicationIncident,
  MemorySync,
  Outcome,
  Patient,
  PatientAllergy,
  Prescription,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { emitMedicationEvent } from "../services/eventService.js";
import { normalizeMedicationName } from "../services/medNormalizer.js";
import { assemblePatientContext } from "../services/patientContextService.js";
import {
  getOrGeneratePatientOverview,
  schedulePatientOverviewRefresh,
} from "../services/patientOverviewService.js";
import { parseDateRange, parsePagination } from "../services/validationHelpers.js";
import { enqueuePatientRecordSync } from "../workers/memorySyncWorker.js";

const uuidParamSchema = z.string().uuid();

const createPatientSchema = z.object({
  patientCode: z.string().min(1).max(64),
  displayName: z.string().min(1).max(200),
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
  medicalHistorySummary: z.string().max(2000).optional().nullable(),
  isSynthetic: z.boolean().optional().default(true),
});

const updatePatientSchema = z
  .object({
    patientCode: z.string().min(1).max(64).optional(),
    displayName: z.string().min(1).max(200).optional(),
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
    medicalHistorySummary: z.string().max(2000).optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided for update",
  });

const createAllergySchema = z.object({
  medicationId: z.string().uuid().optional().nullable(),
  substanceName: z.string().min(2).max(160),
  reactionDescription: z.string().min(2).max(500),
  severity: z.enum(ALLERGY_SEVERITIES).optional().default("UNKNOWN"),
  verificationStatus: z.enum(["PENDING_REVIEW", "VERIFIED"]).optional().default("PENDING_REVIEW"),
});

const CLINICAL_ROLES = ["DOCTOR", "PHARMACIST"];

export function createPatientRoutes(hindsightGateway = new HindsightGateway()) {
  const router = express.Router();

  router.get("/patients", requireAuth, requireRoles(...CLINICAL_ROLES), async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const { limit, page } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });

    const filter = { hospitalId: req.user.hospitalId, deletedAt: null };
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [{ patientCode: regex }, { displayName: regex }];
    }

    const [items, total] = await Promise.all([
      Patient.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Patient.countDocuments(filter),
    ]);

    res.json({ items, total, page, limit });
  } catch (err) {
    next(err);
  }
});

router.post("/patients", requireAuth, requireRoles("DOCTOR"), async (req, res, next) => {
  try {
    const parsed = createPatientSchema.parse(req.body);
    const existing = await Patient.findOne({
      hospitalId: req.user.hospitalId,
      patientCode: parsed.patientCode.trim(),
      deletedAt: null,
    });
    if (existing) {
      throw new ApiError(409, "DUPLICATE_PATIENT_CODE", "Patient code already exists in tenant");
    }

    const patient = await Patient.create({
      hospitalId: req.user.hospitalId,
      patientCode: parsed.patientCode.trim(),
      displayName: parsed.displayName.trim(),
      dateOfBirth: parsed.dateOfBirth ? new Date(parsed.dateOfBirth) : null,
      gender: parsed.gender ? parsed.gender.trim() : null,
      contactPhone: parsed.contactPhone ? parsed.contactPhone.trim() : null,
      contactEmail: parsed.contactEmail ? parsed.contactEmail.trim().toLowerCase() : null,
      address: parsed.address ? parsed.address.trim() : null,
      emergencyContactName: parsed.emergencyContactName ? parsed.emergencyContactName.trim() : null,
      emergencyContactPhone: parsed.emergencyContactPhone ? parsed.emergencyContactPhone.trim() : null,
      medicalHistorySummary: parsed.medicalHistorySummary ? parsed.medicalHistorySummary.trim() : null,
      isSynthetic: parsed.isSynthetic,
    });

    await recordAudit({
      hospitalId: req.user.hospitalId,
      actorId: req.user.id,
      action: "PATIENT_CREATED",
      resourceType: "PATIENT",
      resourceId: patient.id,
      outcome: "SUCCESS",
    });

    schedulePatientOverviewRefresh({
      hospitalId: req.user.hospitalId,
      patientId: patient.id,
      triggeredBy: "PATIENT_CREATED",
      hindsightGateway,
    });

    res.status(201).json(patient);
  } catch (err) {
    next(err);
  }
});

router.get(
  "/patients/:patientId",
  requireAuth,
  requireRoles(...CLINICAL_ROLES),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_VIEWED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });

      res.json(patient);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/patients/:patientId",
  requireAuth,
  requireRoles("DOCTOR"),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const parsed = updatePatientSchema.parse(req.body);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      if (parsed.patientCode && parsed.patientCode.trim() !== patient.patientCode) {
        const duplicate = await Patient.findOne({
          hospitalId: req.user.hospitalId,
          patientCode: parsed.patientCode.trim(),
          deletedAt: null,
        });
        if (duplicate) {
          throw new ApiError(409, "DUPLICATE_PATIENT_CODE", "Patient code already exists in tenant");
        }
        patient.patientCode = parsed.patientCode.trim();
      }
      if (parsed.displayName !== undefined) {
        patient.displayName = parsed.displayName.trim();
      }
      if (parsed.dateOfBirth !== undefined) {
        patient.dateOfBirth = parsed.dateOfBirth ? new Date(parsed.dateOfBirth) : null;
      }
      if (parsed.gender !== undefined) {
        patient.gender = parsed.gender ? parsed.gender.trim() : null;
      }
      if (parsed.contactPhone !== undefined) {
        patient.contactPhone = parsed.contactPhone ? parsed.contactPhone.trim() : null;
      }
      if (parsed.contactEmail !== undefined) {
        patient.contactEmail = parsed.contactEmail ? parsed.contactEmail.trim().toLowerCase() : null;
      }
      if (parsed.address !== undefined) {
        patient.address = parsed.address ? parsed.address.trim() : null;
      }
      if (parsed.emergencyContactName !== undefined) {
        patient.emergencyContactName = parsed.emergencyContactName
          ? parsed.emergencyContactName.trim()
          : null;
      }
      if (parsed.emergencyContactPhone !== undefined) {
        patient.emergencyContactPhone = parsed.emergencyContactPhone
          ? parsed.emergencyContactPhone.trim()
          : null;
      }
      if (parsed.medicalHistorySummary !== undefined) {
        patient.medicalHistorySummary = parsed.medicalHistorySummary
          ? parsed.medicalHistorySummary.trim()
          : null;
      }

      await patient.save();

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_UPDATED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });

      schedulePatientOverviewRefresh({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        triggeredBy: "PATIENT_UPDATED",
        hindsightGateway,
      });

      res.json(patient);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/patients/:patientId",
  requireAuth,
  requireRoles("DOCTOR"),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      patient.deletedAt = new Date();
      await patient.save();

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_ARCHIVED",
        resourceType: "PATIENT",
        resourceId: patient.id,
        outcome: "SUCCESS",
      });

      res.json({ id: patient.id, status: "archived" });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patients/:patientId/allergies",
  requireAuth,
  requireRoles(...CLINICAL_ROLES),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      const items = await PatientAllergy.find({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
      }).sort({ recordedAt: -1 });
      res.json({ items: items.map((a) => a.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/patients/:patientId/allergies",
  requireAuth,
  requireRoles(...CLINICAL_ROLES),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const parsed = createAllergySchema.parse(req.body);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      const normalizedIngredient = normalizeMedicationName(parsed.substanceName);
      const allergy = await PatientAllergy.create({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        medicationId: parsed.medicationId || null,
        normalizedIngredient,
        reactionDescription: parsed.reactionDescription.trim(),
        severity: parsed.severity,
        verificationStatus: parsed.verificationStatus,
        recordedBy: req.user.id,
      });

      await emitMedicationEvent({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        medicationId: parsed.medicationId || null,
        eventType: "ALLERGY_RECORDED",
        summary: `Recorded allergy/intolerance (${normalizedIngredient}): ${allergy.reactionDescription}`,
        actorId: req.user.id,
      });

      if (["VERIFIED", "CORRECTED"].includes(allergy.verificationStatus)) {
        await enqueuePatientRecordSync({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
          entityType: "ALLERGY",
          entityId: allergy.id,
          version: 1,
          eventType: "RETAIN_PATIENT_ALLERGY",
        });
      }

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "ALLERGY_RECORDED",
        resourceType: "PATIENT_ALLERGY",
        resourceId: allergy.id,
        outcome: "SUCCESS",
      });

      schedulePatientOverviewRefresh({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        triggeredBy: "ALLERGY_RECORDED",
        hindsightGateway,
      });

      res.status(201).json(allergy);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patients/:patientId/events",
  requireAuth,
  requireRoles(...CLINICAL_ROLES),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      const { limit, page } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });
      const filter = { hospitalId: req.user.hospitalId, patientId: patient.id };

      if (req.query.eventType) {
        filter.eventType = z.enum(MEDICATION_EVENT_TYPES).parse(req.query.eventType);
      }
      if (req.query.medicationId) {
        filter.medicationId = uuidParamSchema.parse(req.query.medicationId);
      }
      const occurredRange = parseDateRange(req.query.from, req.query.to);
      if (occurredRange) {
        filter.occurredAt = occurredRange;
      }

      const [items, total] = await Promise.all([
        MedicationEvent.find(filter)
          .sort({ occurredAt: -1, createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        MedicationEvent.countDocuments(filter),
      ]);

      res.json({ items: items.map((e) => e.toJSON()), total, page, limit });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/patients/:patientId/timeline",
  requireAuth,
  requireRoles(...CLINICAL_ROLES),
  async (req, res, next) => {
    try {
      const patientId = uuidParamSchema.parse(req.params.patientId);
      const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      const encounters = await Encounter.find({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
      }).sort({ startedAt: -1 });

      const encounterIds = encounters.map((e) => e.id);
      const [prescriptions, incidents, documents, events, allergies] = await Promise.all([
        Prescription.find({
          hospitalId: req.user.hospitalId,
          encounterId: { $in: encounterIds },
        }).sort({ startAt: -1 }),
        MedicationIncident.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
          deletedAt: null,
        }).sort({ occurredAt: -1, createdAt: -1 }),
        Document.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
        }).sort({ createdAt: -1 }),
        MedicationEvent.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
        })
          .sort({ occurredAt: -1, createdAt: -1 })
          .limit(100),
        PatientAllergy.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
        }).sort({ recordedAt: -1 }),
      ]);

      const incidentIds = incidents.map((i) => i.id);
      const [interventions, outcomes, reviews, syncRecords] = await Promise.all([
        Intervention.find({ incidentId: { $in: incidentIds } }).sort({ performedAt: 1 }),
        Outcome.find({ incidentId: { $in: incidentIds } }).sort({ observedAt: 1 }),
        ClinicianReview.find({ incidentId: { $in: incidentIds } }).sort({ reviewedAt: -1 }),
        MemorySync.find({ incidentId: { $in: incidentIds } }).sort({ createdAt: -1 }),
      ]);

      const medIds = new Set();
      for (const p of prescriptions) medIds.add(p.medicationId);
      for (const i of incidents) if (i.medicationId) medIds.add(i.medicationId);
      for (const iv of interventions) {
        if (iv.alternativeMedicationId) medIds.add(iv.alternativeMedicationId);
      }

      const medications = await Medication.find({ _id: { $in: Array.from(medIds) } });
      const medMap = new Map(medications.map((m) => [m.id, m.toJSON()]));

      const groupedByIncident = (items) => {
        const map = new Map();
        for (const item of items) {
          const list = map.get(item.incidentId) || [];
          list.push(item.toJSON());
          map.set(item.incidentId, list);
        }
        return map;
      };

      const ivMap = groupedByIncident(interventions);
      const outMap = groupedByIncident(outcomes);
      const revMap = groupedByIncident(reviews);
      const syncMap = groupedByIncident(syncRecords);

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "PATIENT_TIMELINE_VIEWED",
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
          memorySyncStatus: syncMap.get(i.id)?.[0]?.status || "NOT_ELIGIBLE",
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

  router.get(
    "/patients/:patientId/context",
    requireAuth,
    requireRoles(...CLINICAL_ROLES),
    async (req, res, next) => {
      try {
        const patientId = uuidParamSchema.parse(req.params.patientId);
        const context = await assemblePatientContext({
          hospitalId: req.user.hospitalId,
          patientId,
        });
        if (context.notFound) {
          throw new ApiError(404, "NOT_FOUND", "Patient not found");
        }
        if (context.forbiddenTenant) {
          await assertTenantAccess(req.user, context.forbiddenTenant, "PATIENT", patientId);
        }
        res.json(context);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/patients/:patientId/overview",
    requireAuth,
    requireRoles(...CLINICAL_ROLES),
    async (req, res, next) => {
      try {
        const patientId = uuidParamSchema.parse(req.params.patientId);
        const result = await getOrGeneratePatientOverview({
          hospitalId: req.user.hospitalId,
          patientId,
          actorId: req.user.id,
          hindsightGateway,
          forceRefresh: false,
        });
        if (result.notFound) {
          throw new ApiError(404, "NOT_FOUND", "Patient not found");
        }
        if (result.forbiddenTenant) {
          await assertTenantAccess(req.user, result.forbiddenTenant, "PATIENT", patientId);
        }
        res.json(result.overview);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/patients/:patientId/overview/refresh",
    requireAuth,
    requireRoles(...CLINICAL_ROLES),
    async (req, res, next) => {
      try {
        const patientId = uuidParamSchema.parse(req.params.patientId);
        const result = await getOrGeneratePatientOverview({
          hospitalId: req.user.hospitalId,
          patientId,
          actorId: req.user.id,
          hindsightGateway,
          forceRefresh: true,
        });
        if (result.notFound) {
          throw new ApiError(404, "NOT_FOUND", "Patient not found");
        }
        if (result.forbiddenTenant) {
          await assertTenantAccess(req.user, result.forbiddenTenant, "PATIENT", patientId);
        }
        res.json(result.overview);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

export default createPatientRoutes();
