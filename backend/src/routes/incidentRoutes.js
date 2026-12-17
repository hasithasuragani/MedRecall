import express from "express";
import { z } from "zod";
import { PERMISSIONS } from "../config/permissions.js";
import { patientBankId } from "../integrations/hindsightClient.js";
import {
  assertTenantAccess,
  requireAuth,
  requirePermissions,
  requireRoles,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  CAUSALITY_STATUSES,
  ClinicianReview,
  Encounter,
  INCIDENT_TYPES,
  INTERVENTION_TYPES,
  Intervention,
  Medication,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  OUTCOME_STATUSES,
  Outcome,
  Patient,
  Prescription,
  REPORTED_SOURCES,
  SEVERITIES,
  VERIFICATION_STATUSES,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { emitMedicationEvent } from "../services/eventService.js";

const router = express.Router();

const uuidSchema = z.string().uuid();

const createIncidentSchema = z.object({
  patientId: z.string().uuid(),
  encounterId: z.string().uuid(),
  prescriptionId: z.string().uuid().optional().nullable(),
  medicationId: z.string().uuid().optional().nullable(),
  incidentType: z.enum(INCIDENT_TYPES),
  description: z.string().min(3).max(2000),
  severity: z.enum(SEVERITIES).optional().default("UNKNOWN"),
  causalityStatus: z.enum(CAUSALITY_STATUSES).optional().default("UNASSESSED"),
  reportedSource: z.enum(REPORTED_SOURCES).optional(),
  occurredAt: z.string().datetime({ offset: true }).optional().nullable(),
  verificationStatus: z.enum(["DRAFT", "PENDING_REVIEW"]).optional().default("PENDING_REVIEW"),
});

const verifyIncidentSchema = z.object({
  decision: z.enum(["VERIFIED", "CORRECTED", "REJECTED"]),
  notes: z.string().max(1000).optional().default(""),
  correctionJson: z
    .object({
      description: z.string().min(3).max(2000).optional(),
      severity: z.enum(SEVERITIES).optional(),
      causalityStatus: z.enum(CAUSALITY_STATUSES).optional(),
      incidentType: z.enum(INCIDENT_TYPES).optional(),
    })
    .optional()
    .nullable(),
});

const createInterventionSchema = z.object({
  interventionType: z.enum(INTERVENTION_TYPES),
  description: z.string().min(2).max(1500),
  alternativeMedicationId: z.string().uuid().optional().nullable(),
  performedAt: z.string().datetime({ offset: true }),
});

const createOutcomeSchema = z.object({
  outcomeStatus: z.enum(OUTCOME_STATUSES),
  description: z.string().min(2).max(1500),
  observedAt: z.string().datetime({ offset: true }),
  verificationStatus: z.enum(["PENDING_REVIEW", "VERIFIED"]).optional().default("VERIFIED"),
});

async function ensurePatientMemoryBank(hospitalId, patientId) {
  let bank = await MemoryBank.findOne({ hospitalId, scope: "PATIENT", patientId });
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
}

router.get(
  "/incidents",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  requirePermissions(PERMISSIONS.INCIDENTS_READ),
  async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
      const page = Math.max(Number(req.query.page || 1), 1);
      const filter = { hospitalId: req.user.hospitalId, deletedAt: null };

      if (req.query.patientId) {
        filter.patientId = uuidSchema.parse(req.query.patientId);
      }
      if (req.query.verificationStatus) {
        filter.verificationStatus = z.enum(VERIFICATION_STATUSES).parse(req.query.verificationStatus);
      }
      if (req.query.incidentType) {
        filter.incidentType = z.enum(INCIDENT_TYPES).parse(req.query.incidentType);
      }
      if (req.query.severity) {
        filter.severity = z.enum(SEVERITIES).parse(req.query.severity);
      }
      if (req.query.from || req.query.to) {
        filter.occurredAt = {};
        if (req.query.from) filter.occurredAt.$gte = new Date(String(req.query.from));
        if (req.query.to) filter.occurredAt.$lte = new Date(String(req.query.to));
      }

      const [items, total] = await Promise.all([
        MedicationIncident.find(filter)
          .sort({ occurredAt: -1, createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        MedicationIncident.countDocuments(filter),
      ]);

      const medIds = Array.from(new Set(items.map((i) => i.medicationId).filter(Boolean)));
      const patientIds = Array.from(new Set(items.map((i) => i.patientId).filter(Boolean)));
      const [meds, patients] = await Promise.all([
        Medication.find({ _id: { $in: medIds } }),
        Patient.find({ _id: { $in: patientIds } }).select("patientCode displayName"),
      ]);
      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));
      const patientMap = new Map(patients.map((p) => [p.id, p.toJSON()]));

      res.json({
        items: items.map((i) => ({
          ...i.toJSON(),
          medication: i.medicationId ? medMap.get(i.medicationId) || null : null,
          patient: patientMap.get(i.patientId) || null,
        })),
        total,
        page,
        limit,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/incidents/:id",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const incidentId = uuidSchema.parse(req.params.id);
      const incident = await MedicationIncident.findOne({ _id: incidentId, deletedAt: null });
      if (!incident) {
        throw new ApiError(404, "NOT_FOUND", "Incident not found");
      }
      await assertTenantAccess(req.user, incident.hospitalId, "MEDICATION_INCIDENT", incident.id);

      const [medication, interventions, outcomes, reviews, syncRecords] = await Promise.all([
        incident.medicationId ? Medication.findById(incident.medicationId) : null,
        Intervention.find({ incidentId: incident.id }).sort({ performedAt: 1 }),
        Outcome.find({ incidentId: incident.id }).sort({ observedAt: 1 }),
        ClinicianReview.find({ incidentId: incident.id }).sort({ reviewedAt: -1 }),
        MemorySync.find({ incidentId: incident.id }).sort({ createdAt: -1 }),
      ]);

      res.json({
        ...incident.toJSON(),
        medication: medication ? medication.toJSON() : null,
        interventions: interventions.map((iv) => iv.toJSON()),
        outcomes: outcomes.map((o) => o.toJSON()),
        reviews: reviews.map((r) => r.toJSON()),
        memorySyncStatus: syncRecords[0]?.status || "NOT_ELIGIBLE",
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/incidents",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const parsed = createIncidentSchema.parse(req.body);
      const [patient, encounter] = await Promise.all([
        Patient.findOne({ _id: parsed.patientId, deletedAt: null }),
        Encounter.findById(parsed.encounterId),
      ]);

      if (!patient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found");
      }
      await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

      if (!encounter) {
        throw new ApiError(404, "NOT_FOUND", "Encounter not found");
      }
      await assertTenantAccess(req.user, encounter.hospitalId, "ENCOUNTER", encounter.id);

      if (encounter.patientId !== patient.id) {
        throw new ApiError(
          400,
          "PATIENT_ENCOUNTER_MISMATCH",
          "Encounter does not belong to the specified patient"
        );
      }

      if (parsed.prescriptionId) {
        const rx = await Prescription.findById(parsed.prescriptionId);
        if (!rx || rx.hospitalId !== req.user.hospitalId || rx.encounterId !== encounter.id) {
          throw new ApiError(
            400,
            "INVALID_PRESCRIPTION_REF",
            "Prescription does not match encounter and tenant"
          );
        }
      }

      if (parsed.medicationId) {
        const med = await Medication.findById(parsed.medicationId);
        if (!med) {
          throw new ApiError(404, "NOT_FOUND", "Medication not found");
        }
      }

      const reportedSource =
        parsed.reportedSource || (req.user.role === "PHARMACIST" ? "PHARMACIST" : "CLINICIAN");

      // Safety invariant: patient-reported events can never start as CONFIRMED causality.
      // Pharmacists also cannot directly create CONFIRMED causality incidents.
      const causalityStatus =
        reportedSource === "PATIENT_REPORTED" && parsed.causalityStatus === "CONFIRMED"
          ? "SUSPECTED"
          : req.user.role !== "DOCTOR" && parsed.causalityStatus === "CONFIRMED"
            ? "PROBABLE"
            : parsed.causalityStatus;

      const incident = await MedicationIncident.create({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        prescriptionId: parsed.prescriptionId || null,
        medicationId: parsed.medicationId || null,
        incidentType: parsed.incidentType,
        description: parsed.description.trim(),
        severity: parsed.severity,
        causalityStatus,
        verificationStatus: parsed.verificationStatus,
        reportedSource,
        occurredAt: parsed.occurredAt ? new Date(parsed.occurredAt) : new Date(),
      });

      await emitMedicationEvent({
        hospitalId: req.user.hospitalId,
        patientId: patient.id,
        encounterId: encounter.id,
        medicationId: incident.medicationId,
        prescriptionId: incident.prescriptionId,
        incidentId: incident.id,
        eventType: "INCIDENT_REPORTED",
        summary: `${incident.incidentType} (${incident.causalityStatus}): ${incident.description}`,
        reportedSource,
        actorId: req.user.id,
        occurredAt: incident.occurredAt,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "INCIDENT_CREATED",
        resourceType: "MEDICATION_INCIDENT",
        resourceId: incident.id,
        outcome: "SUCCESS",
        metadata: {
          verificationStatus: incident.verificationStatus,
          reportedSource,
          version: incident.version,
        },
      });

      res.status(201).json({
        incidentId: incident.id,
        verificationStatus: incident.verificationStatus,
        createdAt: incident.createdAt,
        memorySyncStatus: "NOT_ELIGIBLE",
        incident: incident.toJSON(),
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/incidents/:id/verify",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const incidentId = uuidSchema.parse(req.params.id);
      const parsed = verifyIncidentSchema.parse(req.body);

      const incident = await MedicationIncident.findOne({ _id: incidentId, deletedAt: null });
      if (!incident) {
        throw new ApiError(404, "NOT_FOUND", "Incident not found");
      }
      await assertTenantAccess(req.user, incident.hospitalId, "MEDICATION_INCIDENT", incident.id);

      const wasVerified =
        incident.verificationStatus === "VERIFIED" || incident.verificationStatus === "CORRECTED";

      if (parsed.decision === "CORRECTED" && parsed.correctionJson) {
        if (
          parsed.correctionJson.causalityStatus === "CONFIRMED" &&
          req.user.role !== "DOCTOR"
        ) {
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only a doctor may confirm clinical causality (CONFIRMED)"
          );
        }
        if (parsed.correctionJson.description) {
          incident.description = parsed.correctionJson.description.trim();
        }
        if (parsed.correctionJson.severity) {
          incident.severity = parsed.correctionJson.severity;
        }
        if (parsed.correctionJson.causalityStatus) {
          incident.causalityStatus = parsed.correctionJson.causalityStatus;
        }
        if (parsed.correctionJson.incidentType) {
          incident.incidentType = parsed.correctionJson.incidentType;
        }
        incident.version += 1;
      }

      incident.verificationStatus = parsed.decision;
      incident.verifiedBy = req.user.id;
      incident.verifiedAt = new Date();
      await incident.save();

      const review = await ClinicianReview.create({
        hospitalId: req.user.hospitalId,
        incidentId: incident.id,
        reviewerId: req.user.id,
        decision: parsed.decision,
        correctionJson: parsed.correctionJson || null,
        notes: parsed.notes.trim(),
      });

      let memorySyncStatus = "NOT_ELIGIBLE";
      if (parsed.decision === "VERIFIED" || parsed.decision === "CORRECTED") {
        const bank = await ensurePatientMemoryBank(req.user.hospitalId, incident.patientId);
        const eventType = wasVerified ? "RECONCILE_EXPERIENCE" : "RETAIN_EXPERIENCE";
        const syncStatus = wasVerified ? "RECONCILIATION_REQUIRED" : "PENDING";
        const idempotencyKey = `${incident.id}:v${incident.version}:${eventType}`;

        const sync = await MemorySync.findOneAndUpdate(
          { idempotencyKey },
          {
            $setOnInsert: {
              hospitalId: req.user.hospitalId,
              incidentId: incident.id,
              bankId: bank.id,
              eventType,
              idempotencyKey,
              status: syncStatus,
              attempts: 0,
            },
          },
          { upsert: true, new: true }
        );
        memorySyncStatus = sync.status;

        await emitMedicationEvent({
          hospitalId: req.user.hospitalId,
          patientId: incident.patientId,
          encounterId: incident.encounterId,
          medicationId: incident.medicationId,
          incidentId: incident.id,
          eventType: parsed.decision === "CORRECTED" ? "INCIDENT_CORRECTED" : "INCIDENT_VERIFIED",
          summary: `Clinician ${parsed.decision.toLowerCase()} incident v${incident.version}: ${incident.description}`,
          actorId: req.user.id,
        });
      }

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "INCIDENT_VERIFIED",
        resourceType: "MEDICATION_INCIDENT",
        resourceId: incident.id,
        outcome: "SUCCESS",
        metadata: { decision: parsed.decision, version: incident.version },
      });

      res.json({
        incident: incident.toJSON(),
        review: review.toJSON(),
        memorySyncStatus,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/incidents/:id/interventions",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const incidentId = uuidSchema.parse(req.params.id);
      const parsed = createInterventionSchema.parse(req.body);

      const incident = await MedicationIncident.findOne({ _id: incidentId, deletedAt: null });
      if (!incident) {
        throw new ApiError(404, "NOT_FOUND", "Incident not found");
      }
      await assertTenantAccess(req.user, incident.hospitalId, "MEDICATION_INCIDENT", incident.id);

      if (parsed.alternativeMedicationId) {
        const altMed = await Medication.findById(parsed.alternativeMedicationId);
        if (!altMed) {
          throw new ApiError(404, "NOT_FOUND", "Alternative medication not found");
        }
      }

      const intervention = await Intervention.create({
        hospitalId: req.user.hospitalId,
        incidentId: incident.id,
        interventionType: parsed.interventionType,
        description: parsed.description.trim(),
        alternativeMedicationId: parsed.alternativeMedicationId || null,
        performedBy: req.user.id,
        performedAt: new Date(parsed.performedAt),
      });

      await emitMedicationEvent({
        hospitalId: req.user.hospitalId,
        patientId: incident.patientId,
        encounterId: incident.encounterId,
        medicationId: parsed.alternativeMedicationId || incident.medicationId,
        incidentId: incident.id,
        eventType:
          parsed.interventionType === "SWITCHED_MEDICATION"
            ? "MEDICATION_REPLACED"
            : "INTERVENTION_RECORDED",
        summary: `${intervention.interventionType}: ${intervention.description}`,
        actorId: req.user.id,
        occurredAt: intervention.performedAt,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "INTERVENTION_CREATED",
        resourceType: "INTERVENTION",
        resourceId: intervention.id,
        outcome: "SUCCESS",
      });

      res.status(201).json(intervention);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/incidents/:id/outcomes",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const incidentId = uuidSchema.parse(req.params.id);
      const incident = await MedicationIncident.findOne({ _id: incidentId, deletedAt: null });
      if (!incident) {
        throw new ApiError(404, "NOT_FOUND", "Incident not found");
      }
      await assertTenantAccess(req.user, incident.hospitalId, "MEDICATION_INCIDENT", incident.id);

      const items = await Outcome.find({ incidentId: incident.id }).sort({ observedAt: 1 });
      res.json({ items: items.map((o) => o.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/incidents/:id/outcomes",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const incidentId = uuidSchema.parse(req.params.id);
      const parsed = createOutcomeSchema.parse(req.body);

      const incident = await MedicationIncident.findOne({ _id: incidentId, deletedAt: null });
      if (!incident) {
        throw new ApiError(404, "NOT_FOUND", "Incident not found");
      }
      await assertTenantAccess(req.user, incident.hospitalId, "MEDICATION_INCIDENT", incident.id);

      const outcome = await Outcome.create({
        hospitalId: req.user.hospitalId,
        incidentId: incident.id,
        outcomeStatus: parsed.outcomeStatus,
        description: parsed.description.trim(),
        observedAt: new Date(parsed.observedAt),
        verificationStatus: parsed.verificationStatus,
        verifiedBy: parsed.verificationStatus === "VERIFIED" ? req.user.id : null,
      });

      await emitMedicationEvent({
        hospitalId: req.user.hospitalId,
        patientId: incident.patientId,
        encounterId: incident.encounterId,
        medicationId: incident.medicationId,
        incidentId: incident.id,
        eventType: "OUTCOME_RECORDED",
        summary: `Outcome ${outcome.outcomeStatus}: ${outcome.description}`,
        actorId: req.user.id,
        occurredAt: outcome.observedAt,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "OUTCOME_APPENDED",
        resourceType: "OUTCOME",
        resourceId: outcome.id,
        outcome: "SUCCESS",
      });

      res.status(201).json(outcome);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
