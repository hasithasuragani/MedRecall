import express from "express";
import { z } from "zod";
import { assertTenantAccess, requireAuth, requireRoles } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  Encounter,
  Medication,
  Patient,
  PRESCRIPTION_STATUSES,
  Prescription,
  PrescriptionHistory,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { emitMedicationEvent } from "../services/eventService.js";
import { schedulePatientOverviewRefresh } from "../services/patientOverviewService.js";
import { parsePagination } from "../services/validationHelpers.js";
import { enqueuePatientRecordSync } from "../workers/memorySyncWorker.js";
import { normalizeMedicationName } from "../services/medNormalizer.js";

const router = express.Router();
const uuidSchema = z.string().uuid();

const createEncounterSchema = z.object({
  patientId: z.string().uuid(),
  department: z.string().max(120).optional().default(""),
  startedAt: z.string().datetime({ offset: true }),
  endedAt: z.string().datetime({ offset: true }).optional().nullable(),
});

const createMedicationSchema = z.object({
  normalizedIngredient: z.string().min(1).max(160).optional(),
  genericName: z.string().min(1).max(160),
  brandName: z.string().max(160).optional().nullable(),
  strength: z.string().max(80).optional().nullable(),
  dosageForm: z.string().max(80).optional().nullable(),
  route: z.string().max(80).optional().nullable(),
});

const createPrescriptionSchema = z.object({
  encounterId: z.string().uuid(),
  medicationId: z.string().uuid(),
  doseValue: z.number().positive(),
  doseUnit: z.string().min(1).max(40),
  frequency: z.string().min(1).max(80),
  route: z.string().min(1).max(80),
  status: z.enum(PRESCRIPTION_STATUSES).optional().default("ACTIVE"),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }).optional().nullable(),
});

const updatePrescriptionSchema = z
  .object({
    doseValue: z.number().positive().optional(),
    doseUnit: z.string().min(1).max(40).optional(),
    frequency: z.string().min(1).max(80).optional(),
    route: z.string().min(1).max(80).optional(),
    status: z.enum(["ACTIVE", "HELD", "COMPLETED"]).optional(),
    endAt: z.string().datetime({ offset: true }).optional().nullable(),
    changeReason: z.string().min(2).max(500),
  })
  .refine(
    (d) =>
      d.doseValue !== undefined ||
      d.doseUnit !== undefined ||
      d.frequency !== undefined ||
      d.route !== undefined ||
      d.status !== undefined ||
      d.endAt !== undefined,
    { message: "At least one prescription field must be updated" }
  );

const discontinueSchema = z.object({
  reason: z.string().min(2).max(500),
  endedAt: z.string().datetime({ offset: true }).optional().nullable(),
});

router.post("/encounters", requireAuth, requireRoles("DOCTOR"), async (req, res, next) => {
  try {
    const parsed = createEncounterSchema.parse(req.body);
    const patient = await Patient.findOne({ _id: parsed.patientId, deletedAt: null });
    if (!patient) {
      throw new ApiError(404, "NOT_FOUND", "Patient not found");
    }
    await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

    const encounter = await Encounter.create({
      hospitalId: req.user.hospitalId,
      patientId: patient.id,
      clinicianId: req.user.id,
      department: parsed.department.trim(),
      startedAt: new Date(parsed.startedAt),
      endedAt: parsed.endedAt ? new Date(parsed.endedAt) : null,
    });

    await recordAudit({
      hospitalId: req.user.hospitalId,
      actorId: req.user.id,
      action: "ENCOUNTER_CREATED",
      resourceType: "ENCOUNTER",
      resourceId: encounter.id,
      outcome: "SUCCESS",
    });

    res.status(201).json(encounter);
  } catch (err) {
    next(err);
  }
});

router.get("/medications", requireAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
    const filter = {};

    if (q) {
      const normalized = normalizeMedicationName(q);
      const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rawRegex = new RegExp(escape(q), "i");
      const normRegex = new RegExp(escape(normalized), "i");
      filter.$or = [
        { normalizedIngredient: normRegex },
        { genericName: rawRegex },
        { brandName: rawRegex },
      ];
    }

    const items = await Medication.find(filter).sort({ genericName: 1 }).limit(limit);
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/medications",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST", "ADMIN"),
  async (req, res, next) => {
    try {
      const parsed = createMedicationSchema.parse(req.body);
      const normalizedIngredient = normalizeMedicationName(
        parsed.normalizedIngredient || parsed.genericName
      );

      const medication = await Medication.create({
        normalizedIngredient,
        genericName: parsed.genericName.trim(),
        brandName: parsed.brandName ? parsed.brandName.trim() : null,
        strength: parsed.strength ? parsed.strength.trim() : null,
        dosageForm: parsed.dosageForm ? parsed.dosageForm.trim() : null,
        route: parsed.route ? parsed.route.trim() : null,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "MEDICATION_CREATED",
        resourceType: "MEDICATION",
        resourceId: medication.id,
        outcome: "SUCCESS",
      });

      res.status(201).json(medication);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/prescriptions",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const { limit, page } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });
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
        const reqPid = uuidSchema.parse(req.query.patientId);
        filter.patientId = activePatientIds.includes(reqPid) ? reqPid : "__none__";
      }
      if (req.query.encounterId) filter.encounterId = uuidSchema.parse(req.query.encounterId);
      if (req.query.status) filter.status = z.enum(PRESCRIPTION_STATUSES).parse(req.query.status);

      const [items, total] = await Promise.all([
        Prescription.find(filter)
          .sort({ startAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        Prescription.countDocuments(filter),
      ]);

      const medIds = Array.from(new Set(items.map((p) => p.medicationId)));
      const patientIds = Array.from(new Set(items.map((p) => p.patientId).filter(Boolean)));
      const [meds, patients] = await Promise.all([
        Medication.find({ _id: { $in: medIds } }),
        Patient.find({ _id: { $in: patientIds }, deletedAt: null }),
      ]);
      const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));
      const patMap = new Map(
        patients.map((pt) => [pt.id, { id: pt.id, patientCode: pt.patientCode, displayName: pt.displayName }])
      );

      res.json({
        items: items.map((p) => ({
          ...p.toJSON(),
          medication: medMap.get(p.medicationId) || null,
          patient: p.patientId ? patMap.get(p.patientId) || null : null,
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

router.post("/prescriptions", requireAuth, requireRoles("DOCTOR"), async (req, res, next) => {
  try {
    const parsed = createPrescriptionSchema.parse(req.body);
    const [encounter, medication] = await Promise.all([
      Encounter.findById(parsed.encounterId),
      Medication.findById(parsed.medicationId),
    ]);

    if (!encounter) {
      throw new ApiError(404, "NOT_FOUND", "Encounter not found");
    }
    await assertTenantAccess(req.user, encounter.hospitalId, "ENCOUNTER", encounter.id);

    const activePatient = await Patient.findOne({ _id: encounter.patientId, deletedAt: null });
    if (!activePatient) {
      throw new ApiError(404, "NOT_FOUND", "Patient not found or archived");
    }

    if (!medication) {
      throw new ApiError(404, "NOT_FOUND", "Medication not found");
    }

    const prescription = await Prescription.create({
      hospitalId: req.user.hospitalId,
      patientId: encounter.patientId,
      encounterId: encounter.id,
      medicationId: medication.id,
      prescriberId: req.user.id,
      doseValue: parsed.doseValue,
      doseUnit: parsed.doseUnit.trim(),
      frequency: parsed.frequency.trim(),
      route: parsed.route.trim(),
      status: parsed.status,
      startAt: new Date(parsed.startAt),
      endAt: parsed.endAt ? new Date(parsed.endAt) : null,
      version: 1,
    });

    await PrescriptionHistory.create({
      hospitalId: req.user.hospitalId,
      prescriptionId: prescription.id,
      patientId: encounter.patientId,
      medicationId: medication.id,
      version: 1,
      changeType: "INITIATED",
      doseValue: prescription.doseValue,
      doseUnit: prescription.doseUnit,
      frequency: prescription.frequency,
      route: prescription.route,
      status: prescription.status,
      changeReason: "Initial prescription",
      changedBy: req.user.id,
      changedAt: prescription.startAt,
    });

    await emitMedicationEvent({
      hospitalId: req.user.hospitalId,
      patientId: encounter.patientId,
      encounterId: encounter.id,
      medicationId: medication.id,
      prescriptionId: prescription.id,
      eventType: "MEDICATION_INITIATED",
      summary: `Initiated ${medication.genericName} ${prescription.doseValue} ${prescription.doseUnit} ${prescription.frequency} (${prescription.route})`,
      actorId: req.user.id,
      occurredAt: prescription.startAt,
    });

    await enqueuePatientRecordSync({
      hospitalId: req.user.hospitalId,
      patientId: encounter.patientId,
      entityType: "PRESCRIPTION",
      entityId: prescription.id,
      version: prescription.version,
      eventType: "RETAIN_PATIENT_PRESCRIPTION",
    });

    await recordAudit({
      hospitalId: req.user.hospitalId,
      actorId: req.user.id,
      action: "PRESCRIPTION_CREATED",
      resourceType: "PRESCRIPTION",
      resourceId: prescription.id,
      outcome: "SUCCESS",
    });

    schedulePatientOverviewRefresh({
      hospitalId: req.user.hospitalId,
      patientId: encounter.patientId,
      triggeredBy: "PRESCRIPTION_CREATED",
    });

    res.status(201).json(prescription);
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/prescriptions/:prescriptionId",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const prescriptionId = uuidSchema.parse(req.params.prescriptionId);
      const parsed = updatePrescriptionSchema.parse(req.body);

      const rx = await Prescription.findById(prescriptionId);
      if (!rx) {
        throw new ApiError(404, "NOT_FOUND", "Prescription not found");
      }
      await assertTenantAccess(req.user, rx.hospitalId, "PRESCRIPTION", rx.id);

      const encounter = await Encounter.findById(rx.encounterId);
      const patientId = rx.patientId || encounter?.patientId;
      const activePatient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!activePatient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found or archived");
      }
      const med = await Medication.findById(rx.medicationId);

      const prevDose = rx.doseValue;
      const prevStatus = rx.status;

      if (parsed.doseValue !== undefined) rx.doseValue = parsed.doseValue;
      if (parsed.doseUnit !== undefined) rx.doseUnit = parsed.doseUnit.trim();
      if (parsed.frequency !== undefined) rx.frequency = parsed.frequency.trim();
      if (parsed.route !== undefined) rx.route = parsed.route.trim();
      if (parsed.status !== undefined) rx.status = parsed.status;
      if (parsed.endAt !== undefined) rx.endAt = parsed.endAt ? new Date(parsed.endAt) : null;
      rx.patientId = patientId;
      rx.version += 1;
      await rx.save();

      const doseChanged = parsed.doseValue !== undefined && parsed.doseValue !== prevDose;
      const changeType = doseChanged ? "DOSE_CHANGED" : "STATUS_CHANGED";

      await PrescriptionHistory.create({
        hospitalId: rx.hospitalId,
        prescriptionId: rx.id,
        patientId,
        medicationId: rx.medicationId,
        version: rx.version,
        changeType,
        doseValue: rx.doseValue,
        doseUnit: rx.doseUnit,
        frequency: rx.frequency,
        route: rx.route,
        status: rx.status,
        changeReason: parsed.changeReason.trim(),
        changedBy: req.user.id,
      });

      let eventType = "PRESCRIPTION_UPDATED";
      if (doseChanged && rx.doseValue > prevDose) eventType = "DOSAGE_INCREASED";
      else if (doseChanged && rx.doseValue < prevDose) eventType = "DOSAGE_DECREASED";
      else if (parsed.status === "HELD" && prevStatus !== "HELD") eventType = "MEDICATION_HELD";

      await emitMedicationEvent({
        hospitalId: rx.hospitalId,
        patientId,
        encounterId: rx.encounterId,
        medicationId: rx.medicationId,
        prescriptionId: rx.id,
        eventType,
        summary: `${med?.genericName || "Medication"} updated (${rx.doseValue} ${rx.doseUnit}, ${rx.frequency}, ${rx.status}): ${parsed.changeReason.trim()}`,
        actorId: req.user.id,
        metadata: { version: rx.version, previousDose: prevDose, newDose: rx.doseValue },
      });

      await enqueuePatientRecordSync({
        hospitalId: rx.hospitalId,
        patientId,
        entityType: "PRESCRIPTION",
        entityId: rx.id,
        version: rx.version,
        eventType: "RETAIN_PATIENT_PRESCRIPTION",
      });

      await recordAudit({
        hospitalId: rx.hospitalId,
        actorId: req.user.id,
        action: "PRESCRIPTION_UPDATED",
        resourceType: "PRESCRIPTION",
        resourceId: rx.id,
        outcome: "SUCCESS",
        metadata: { version: rx.version, changeType },
      });

      schedulePatientOverviewRefresh({
        hospitalId: rx.hospitalId,
        patientId,
        triggeredBy: "PRESCRIPTION_UPDATED",
      });

      res.json(rx);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/prescriptions/:prescriptionId/discontinue",
  requireAuth,
  requireRoles("DOCTOR"),
  async (req, res, next) => {
    try {
      const prescriptionId = uuidSchema.parse(req.params.prescriptionId);
      const parsed = discontinueSchema.parse(req.body);

      const rx = await Prescription.findById(prescriptionId);
      if (!rx) {
        throw new ApiError(404, "NOT_FOUND", "Prescription not found");
      }
      await assertTenantAccess(req.user, rx.hospitalId, "PRESCRIPTION", rx.id);

      const encounter = await Encounter.findById(rx.encounterId);
      const patientId = rx.patientId || encounter?.patientId;
      const activePatient = await Patient.findOne({ _id: patientId, deletedAt: null });
      if (!activePatient) {
        throw new ApiError(404, "NOT_FOUND", "Patient not found or archived");
      }
      const med = await Medication.findById(rx.medicationId);

      rx.patientId = patientId;
      rx.status = "DISCONTINUED";
      rx.discontinuationReason = parsed.reason.trim();
      rx.endAt = parsed.endedAt ? new Date(parsed.endedAt) : new Date();
      rx.version += 1;
      await rx.save();

      await PrescriptionHistory.create({
        hospitalId: rx.hospitalId,
        prescriptionId: rx.id,
        patientId,
        medicationId: rx.medicationId,
        version: rx.version,
        changeType: "DISCONTINUED",
        doseValue: rx.doseValue,
        doseUnit: rx.doseUnit,
        frequency: rx.frequency,
        route: rx.route,
        status: rx.status,
        changeReason: rx.discontinuationReason,
        changedBy: req.user.id,
        changedAt: rx.endAt,
      });

      await emitMedicationEvent({
        hospitalId: rx.hospitalId,
        patientId,
        encounterId: rx.encounterId,
        medicationId: rx.medicationId,
        prescriptionId: rx.id,
        eventType: "MEDICATION_DISCONTINUED",
        summary: `Discontinued ${med?.genericName || "Medication"}: ${rx.discontinuationReason}`,
        actorId: req.user.id,
        occurredAt: rx.endAt,
      });

      await enqueuePatientRecordSync({
        hospitalId: rx.hospitalId,
        patientId,
        entityType: "PRESCRIPTION",
        entityId: rx.id,
        version: rx.version,
        eventType: "RETAIN_PATIENT_PRESCRIPTION",
      });

      await recordAudit({
        hospitalId: rx.hospitalId,
        actorId: req.user.id,
        action: "PRESCRIPTION_DISCONTINUED",
        resourceType: "PRESCRIPTION",
        resourceId: rx.id,
        outcome: "SUCCESS",
        metadata: { version: rx.version },
      });

      schedulePatientOverviewRefresh({
        hospitalId: rx.hospitalId,
        patientId,
        triggeredBy: "PRESCRIPTION_DISCONTINUED",
      });

      res.json(rx);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/prescriptions/:prescriptionId/history",
  requireAuth,
  requireRoles("DOCTOR", "PHARMACIST"),
  async (req, res, next) => {
    try {
      const prescriptionId = uuidSchema.parse(req.params.prescriptionId);
      const rx = await Prescription.findById(prescriptionId);
      if (!rx) {
        throw new ApiError(404, "NOT_FOUND", "Prescription not found");
      }
      await assertTenantAccess(req.user, rx.hospitalId, "PRESCRIPTION", rx.id);

      const history = await PrescriptionHistory.find({ prescriptionId: rx.id }).sort({
        version: 1,
      });
      res.json({ items: history.map((h) => h.toJSON()) });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
