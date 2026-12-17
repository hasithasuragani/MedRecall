import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import { PERMISSIONS } from "../config/permissions.js";
import {
  assertTenantAccess,
  requireAuth,
  requirePermissions,
  requireRoles,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { Medication, MedicationReview, Patient } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { runMedicationReview } from "../services/recallService.js";

const reviewSchema = z.object({
  patientId: z.string().uuid(),
  medicationId: z.string().uuid(),
  encounterId: z.string().uuid().optional().nullable(),
  reviewContext: z.string().max(500).optional().default(""),
});

const dispositionSchema = z.object({
  disposition: z.enum([
    "ACKNOWLEDGED",
    "ALTERNATIVE_CONSIDERED",
    "PROCEEDED_WITH_MONITORING",
    "DEFERRED",
  ]),
});

const uuidSchema = z.string().uuid();

const recallLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many recall requests; please try again shortly"));
  },
});

export function createReviewRoutes(hindsightGateway) {
  const router = express.Router();

  router.get(
    "/medication-reviews",
    requireAuth,
    requireRoles("DOCTOR", "PHARMACIST"),
    requirePermissions(PERMISSIONS.ALERTS_READ),
    async (req, res, next) => {
      try {
        const limit = Math.min(Math.max(Number(req.query.limit || 25), 1), 100);
        const filter = { hospitalId: req.user.hospitalId };
        if (req.query.patientId) filter.patientId = uuidSchema.parse(req.query.patientId);
        if (req.query.disposition) filter.disposition = String(req.query.disposition);

        const reviews = await MedicationReview.find(filter)
          .sort({ createdAt: -1 })
          .limit(limit);

        const patientIds = Array.from(new Set(reviews.map((r) => r.patientId)));
        const medIds = Array.from(new Set(reviews.map((r) => r.medicationId)));
        const [patients, meds] = await Promise.all([
          Patient.find({ _id: { $in: patientIds } }).select("patientCode displayName"),
          Medication.find({ _id: { $in: medIds } }),
        ]);
        const patientMap = new Map(patients.map((p) => [p.id, p.toJSON()]));
        const medMap = new Map(meds.map((m) => [m.id, m.toJSON()]));

        res.json({
          items: reviews.map((r) => ({
            ...r.toJSON(),
            patient: patientMap.get(r.patientId) || null,
            medication: medMap.get(r.medicationId) || null,
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/medication-reviews",
    requireAuth,
    requireRoles("DOCTOR", "PHARMACIST"),
    recallLimiter,
    async (req, res, next) => {
      try {
        const parsed = reviewSchema.parse(req.body);
        const result = await runMedicationReview({
          hospitalId: req.user.hospitalId,
          patientId: parsed.patientId,
          medicationId: parsed.medicationId,
          encounterId: parsed.encounterId || null,
          clinicianId: req.user.id,
          reviewContext: parsed.reviewContext,
          hindsightGateway,
        });

        if (result.notFound) {
          throw new ApiError(404, "NOT_FOUND", `${result.notFound} not found`);
        }
        if (result.forbiddenTenant) {
          await assertTenantAccess(
            req.user,
            result.forbiddenTenant,
            result.resourceType,
            result.resourceId
          );
        }

        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/medication-reviews/:reviewId/disposition",
    requireAuth,
    requireRoles("DOCTOR", "PHARMACIST"),
    async (req, res, next) => {
      try {
        const reviewId = uuidSchema.parse(req.params.reviewId);
        const parsed = dispositionSchema.parse(req.body);
        const review = await MedicationReview.findById(reviewId);
        if (!review) {
          throw new ApiError(404, "NOT_FOUND", "Medication review not found");
        }
        await assertTenantAccess(req.user, review.hospitalId, "MEDICATION_REVIEW", review.id);

        review.disposition = parsed.disposition;
        await review.save();

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "REVIEW_DISPOSITION_RECORDED",
          resourceType: "MEDICATION_REVIEW",
          resourceId: review.id,
          outcome: "SUCCESS",
          metadata: { disposition: review.disposition },
        });

        res.json(review);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/alerts/:patientId",
    requireAuth,
    requireRoles("DOCTOR", "PHARMACIST"),
    async (req, res, next) => {
      try {
        const patientId = uuidSchema.parse(req.params.patientId);
        const patient = await Patient.findById(patientId);
        if (!patient) {
          throw new ApiError(404, "NOT_FOUND", "Patient not found");
        }
        await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

        const alerts = await MedicationReview.find({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
        })
          .sort({ createdAt: -1 })
          .limit(20);

        res.json({ patientId: patient.id, items: alerts.map((a) => a.toJSON()) });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
