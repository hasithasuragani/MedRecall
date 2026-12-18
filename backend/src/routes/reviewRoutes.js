import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import { assertTenantAccess, requireAuth, requireRoles } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { MedicationReview, Patient } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { runMedicationReview } from "../services/recallService.js";

const reviewSchema = z.object({
  patientId: z.string().uuid(),
  medicationId: z.string().uuid(),
  encounterId: z.string().uuid().optional().nullable(),
  reviewContext: z.string().max(500).optional().default(""),
  forceRefreshKnowledge: z.boolean().optional().default(false),
});

const dispositionSchema = z.object({
  disposition: z.enum([
    "PENDING",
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
          forceRefreshKnowledge: parsed.forceRefreshKnowledge,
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
          action:
            review.disposition === "PENDING"
              ? "REVIEW_DISPOSITION_REOPENED"
              : "REVIEW_DISPOSITION_RECORDED",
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
        const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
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

  router.get(
    "/medication-reviews/:reviewId",
    requireAuth,
    requireRoles("DOCTOR", "PHARMACIST"),
    async (req, res, next) => {
      try {
        const reviewId = uuidSchema.parse(req.params.reviewId);
        const review = await MedicationReview.findById(reviewId);
        if (!review) {
          throw new ApiError(404, "NOT_FOUND", "Medication review not found");
        }
        await assertTenantAccess(req.user, review.hospitalId, "MEDICATION_REVIEW", review.id);
        res.json({
          ...review.toJSON(),
          reviewId: review.id,
          intelligence: review.intelligenceReport || null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
