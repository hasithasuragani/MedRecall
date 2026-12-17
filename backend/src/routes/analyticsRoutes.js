import express from "express";
import { z } from "zod";
import { PERMISSIONS } from "../config/permissions.js";
import { requireAuth, requirePermissions, requireRoles } from "../middleware/auth.js";
import { recordAudit } from "../services/auditService.js";
import { getDashboardMetrics, getInstitutionalPatterns } from "../services/patternService.js";

const router = express.Router();

router.get(
  "/analytics/patterns",
  requireAuth,
  requireRoles("ADMIN"),
  requirePermissions(PERMISSIONS.ANALYTICS_PATTERNS_READ),
  async (req, res, next) => {
    try {
      const windowDays = Math.min(Math.max(Number(req.query.windowDays || 180), 1), 3650);
      const medicationId = req.query.medicationId
        ? z.string().uuid().parse(req.query.medicationId)
        : null;

      const result = await getInstitutionalPatterns({
        hospitalId: req.user.hospitalId,
        medicationId,
        windowDays,
      });

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "INSTITUTIONAL_PATTERNS_VIEWED",
        resourceType: "ANALYTICS",
        outcome: "SUCCESS",
        metadata: { windowDays, signalCount: result.signals.length },
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/analytics/dashboard",
  requireAuth,
  requirePermissions(PERMISSIONS.ANALYTICS_DASHBOARD_READ),
  async (req, res, next) => {
    try {
      const metrics = await getDashboardMetrics({
        hospitalId: req.user.hospitalId,
        role: req.user.role,
        userId: req.user.id,
      });
      res.json(metrics);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
