import express from "express";
import { z } from "zod";
import { checkDbHealth } from "../config/db.js";
import { PERMISSIONS } from "../config/permissions.js";
import {
  assertTenantAccess,
  hashPassword,
  requireAuth,
  requirePermissions,
  requireRoles,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  AuditLog,
  AUTH_PROVIDERS,
  MemorySync,
  Patient,
  PatientLinkToken,
  RefreshToken,
  ROLES,
  SchemaMeta,
  User,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { issuePatientLinkToken } from "../services/patientLinkService.js";
import { processPendingOutbox } from "../workers/memorySyncWorker.js";

const uuidSchema = z.string().uuid();

const createUserSchema = z
  .object({
    name: z.string().min(2).max(150),
    email: z.string().email(),
    password: z.string().min(8).max(128).optional().nullable(),
    role: z.enum(ROLES),
    authProvider: z.enum(AUTH_PROVIDERS).optional().default("LOCAL"),
    patientId: z.string().uuid().optional().nullable(),
  })
  .refine(
    (data) => data.authProvider === "GOOGLE" || Boolean(data.password && data.password.length >= 8),
    {
      message: "Password of at least 8 characters is required for LOCAL or BOTH auth providers",
      path: ["password"],
    }
  );

const updateUserSchema = z
  .object({
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
    name: z.string().min(2).max(150).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

const reconcileUserSchema = z.object({
  role: z.enum(ROLES),
  isActive: z.boolean().optional().default(true),
});

const issueLinkTokenSchema = z.object({
  expiresInHours: z.number().int().min(1).max(720).optional().default(72),
});

export function createAdminRoutes(hindsightGateway) {
  const router = express.Router();

  router.get(
    "/admin/users",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_USERS_MANAGE),
    async (req, res, next) => {
      try {
        const filter = { hospitalId: req.user.hospitalId };
        if (req.query.role) {
          filter.role = z.enum(ROLES).parse(req.query.role);
        }
        const users = await User.find(filter)
          .select("-passwordHash")
          .sort({ createdAt: -1 });
        res.json({ items: users.map((u) => u.toJSON()) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/users",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_USERS_MANAGE),
    async (req, res, next) => {
      try {
        const parsed = createUserSchema.parse(req.body);
        const email = parsed.email.trim().toLowerCase();
        const existing = await User.findOne({ hospitalId: req.user.hospitalId, email });
        if (existing) {
          throw new ApiError(409, "DUPLICATE_EMAIL", "User email already exists in this tenant");
        }

        let linkedPatientId = null;
        if (parsed.patientId) {
          if (parsed.role !== "PATIENT") {
            throw new ApiError(400, "INVALID_PATIENT_LINK", "Only PATIENT accounts may link a patientId");
          }
          const patient = await Patient.findOne({
            _id: parsed.patientId,
            hospitalId: req.user.hospitalId,
            deletedAt: null,
          });
          if (!patient) {
            throw new ApiError(404, "NOT_FOUND", "Patient record not found in this tenant");
          }
          const alreadyClaimed = await User.findOne({ patientId: patient.id });
          if (alreadyClaimed) {
            throw new ApiError(409, "PATIENT_ALREADY_LINKED", "Patient record is already linked");
          }
          linkedPatientId = patient.id;
        }

        const passwordHash = parsed.password ? await hashPassword(parsed.password) : null;
        const user = await User.create({
          hospitalId: req.user.hospitalId,
          name: parsed.name.trim(),
          email,
          passwordHash,
          authProvider: parsed.authProvider,
          emailVerified: parsed.authProvider === "GOOGLE",
          role: parsed.role,
          patientId: linkedPatientId,
          isActive: true,
        });

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "USER_CREATED",
          resourceType: "USER",
          resourceId: user.id,
          outcome: "SUCCESS",
          metadata: { role: user.role, authProvider: user.authProvider },
        });

        const out = user.toJSON();
        delete out.passwordHash;
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/admin/users/:userId",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_USERS_MANAGE),
    async (req, res, next) => {
      try {
        const userId = uuidSchema.parse(req.params.userId);
        const parsed = updateUserSchema.parse(req.body);
        const target = await User.findById(userId);
        if (!target) {
          throw new ApiError(404, "NOT_FOUND", "User not found");
        }
        await assertTenantAccess(req.user, target.hospitalId, "USER", target.id);

        if (target.pendingRoleReconciliation && !parsed.role) {
          throw new ApiError(
            400,
            "ROLE_RECONCILIATION_REQUIRED",
            "Legacy account must be assigned a valid role via reconciliation"
          );
        }

        const prevRole = target.role;
        const prevActive = target.isActive;

        if (parsed.role !== undefined) {
          target.role = parsed.role;
          target.pendingRoleReconciliation = false;
        }
        if (parsed.isActive !== undefined) target.isActive = parsed.isActive;
        if (parsed.name !== undefined) target.name = parsed.name.trim();
        await target.save();

        if (parsed.isActive === false) {
          await RefreshToken.updateMany(
            { userId: target.id, revokedAt: null },
            { $set: { revokedAt: new Date() } }
          );
        }

        if (parsed.role !== undefined && parsed.role !== prevRole) {
          await recordAudit({
            hospitalId: req.user.hospitalId,
            actorId: req.user.id,
            action: "ROLE_CHANGED",
            resourceType: "USER",
            resourceId: target.id,
            outcome: "SUCCESS",
            metadata: { oldRole: prevRole, newRole: target.role },
          });
        }
        if (parsed.isActive !== undefined && parsed.isActive !== prevActive) {
          await recordAudit({
            hospitalId: req.user.hospitalId,
            actorId: req.user.id,
            action: "USER_STATUS_CHANGED",
            resourceType: "USER",
            resourceId: target.id,
            outcome: "SUCCESS",
            metadata: { isActive: target.isActive },
          });
        }

        const out = target.toJSON();
        delete out.passwordHash;
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/users/:userId/reconcile",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_USERS_MANAGE),
    async (req, res, next) => {
      try {
        const userId = uuidSchema.parse(req.params.userId);
        const parsed = reconcileUserSchema.parse(req.body);
        const target = await User.findById(userId);
        if (!target) {
          throw new ApiError(404, "NOT_FOUND", "User not found");
        }
        await assertTenantAccess(req.user, target.hospitalId, "USER", target.id);

        const prevLegacy = target.legacyRole || target.role;
        target.role = parsed.role;
        target.isActive = parsed.isActive;
        target.pendingRoleReconciliation = false;
        await target.save();

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "LEGACY_ROLE_RECONCILED",
          resourceType: "USER",
          resourceId: target.id,
          outcome: "SUCCESS",
          metadata: { previousLegacyRole: prevLegacy, assignedRole: target.role },
        });

        const out = target.toJSON();
        delete out.passwordHash;
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // Admin patient-record governance (metadata + linking status only, no clinical PHI timelines)
  router.get(
    "/admin/patients",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_PATIENTS_MANAGE),
    async (req, res, next) => {
      try {
        const patients = await Patient.find({
          hospitalId: req.user.hospitalId,
          deletedAt: null,
        })
          .sort({ createdAt: -1 })
          .limit(100);

        const patientIds = patients.map((p) => p.id);
        const [linkedUsers, activeTokens] = await Promise.all([
          User.find({
            hospitalId: req.user.hospitalId,
            patientId: { $in: patientIds },
          }).select("id email name isActive patientId"),
          PatientLinkToken.find({
            hospitalId: req.user.hospitalId,
            patientId: { $in: patientIds },
            usedAt: null,
            expiresAt: { $gt: new Date() },
          }).sort({ createdAt: -1 }),
        ]);

        const userByPatient = new Map(linkedUsers.map((u) => [u.patientId, u]));
        const tokenByPatient = new Map();
        for (const t of activeTokens) {
          if (!tokenByPatient.has(t.patientId)) tokenByPatient.set(t.patientId, t);
        }

        res.json({
          items: patients.map((p) => {
            const linked = userByPatient.get(p.id);
            const activeTok = tokenByPatient.get(p.id);
            return {
              id: p.id,
              patientCode: p.patientCode,
              displayName: p.displayName,
              dateOfBirth: p.dateOfBirth,
              isSynthetic: p.isSynthetic,
              createdAt: p.createdAt,
              linkedAccount: linked
                ? {
                    userId: linked.id,
                    email: linked.email,
                    name: linked.name,
                    isActive: linked.isActive,
                  }
                : null,
              pendingLinkToken: activeTok
                ? {
                    tokenHint: activeTok.tokenHint,
                    expiresAt: activeTok.expiresAt,
                  }
                : null,
            };
          }),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/patients/:patientId/link-token",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_PATIENTS_MANAGE),
    async (req, res, next) => {
      try {
        const patientId = uuidSchema.parse(req.params.patientId);
        const parsed = issueLinkTokenSchema.parse(req.body || {});
        const issued = await issuePatientLinkToken({
          hospitalId: req.user.hospitalId,
          patientId,
          issuedBy: req.user.id,
          expiresInHours: parsed.expiresInHours,
        });
        res.status(201).json(issued);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/system-health",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_SYSTEM_HEALTH_READ),
    async (req, res, next) => {
      try {
        const [dbOk, hindsightStatus, schemaMeta, countsRaw] = await Promise.all([
          checkDbHealth(),
          hindsightGateway.checkHealth(),
          SchemaMeta.findById("medrecall_schema"),
          MemorySync.aggregate([
            { $match: { hospitalId: req.user.hospitalId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
          ]),
        ]);

        const syncCounts = {};
        for (const row of countsRaw) {
          syncCounts[row._id] = row.count;
        }

        res.json({
          status: dbOk ? "ok" : "degraded",
          database: dbOk ? "ok" : "unavailable",
          hindsight: hindsightStatus,
          schemaVersion: schemaMeta?.schemaVersion || "unknown",
          syncCounts,
          checkedAt: new Date().toISOString(),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/memory-sync",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_MEMORY_SYNC_MANAGE),
    async (req, res, next) => {
      try {
        const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 200);
        const [jobs, countsRaw] = await Promise.all([
          MemorySync.find({ hospitalId: req.user.hospitalId })
            .sort({ createdAt: -1 })
            .limit(limit),
          MemorySync.aggregate([
            { $match: { hospitalId: req.user.hospitalId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
          ]),
        ]);

        const counts = {};
        for (const row of countsRaw) {
          counts[row._id] = row.count;
        }

        res.json({ counts, items: jobs.map((j) => j.toJSON()) });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/memory-sync/run",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_MEMORY_SYNC_MANAGE),
    async (req, res, next) => {
      try {
        // Strictly scoped to the authenticated admin's hospital
        const processed = await processPendingOutbox({
          hindsightGateway,
          hospitalId: req.user.hospitalId,
          batchSize: 25,
        });
        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "MEMORY_SYNC_MANUAL_RUN",
          resourceType: "MEMORY_SYNC",
          outcome: "SUCCESS",
          metadata: { processed },
        });
        res.json({ processed });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/memory-sync/:id/retry",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_MEMORY_SYNC_MANAGE),
    async (req, res, next) => {
      try {
        const syncId = uuidSchema.parse(req.params.id);
        const job = await MemorySync.findById(syncId);
        if (!job) {
          throw new ApiError(404, "NOT_FOUND", "Memory sync record not found");
        }
        await assertTenantAccess(req.user, job.hospitalId, "MEMORY_SYNC", job.id);

        job.status = "RETRY";
        job.nextRetryAt = new Date();
        job.lastError = null;
        await job.save();

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "MEMORY_SYNC_RETRY_QUEUED",
          resourceType: "MEMORY_SYNC",
          resourceId: job.id,
          outcome: "SUCCESS",
        });

        res.json(job);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/audit-logs",
    requireAuth,
    requireRoles("ADMIN"),
    requirePermissions(PERMISSIONS.ADMIN_AUDIT_READ),
    async (req, res, next) => {
      try {
        const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 200);
        const items = await AuditLog.find({ hospitalId: req.user.hospitalId })
          .sort({ occurredAt: -1 })
          .limit(limit);
        res.json({ items: items.map((item) => item.toJSON()) });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
