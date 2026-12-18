import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import { checkDbHealth } from "../config/db.js";
import {
  assertTenantAccess,
  hashPassword,
  hashToken,
  requireAuth,
  requireRoles,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  AuditLog,
  Document,
  MemorySync,
  Patient,
  PatientLinkToken,
  RefreshToken,
  ROLES,
  User,
} from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { processPendingOutbox } from "../workers/memorySyncWorker.js";

const uuidSchema = z.string().uuid();

const createUserSchema = z.object({
  name: z.string().min(2).max(150),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(ROLES),
  patientId: z.string().uuid().optional().nullable(),
});

const updateUserSchema = z
  .object({
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
    name: z.string().min(2).max(150).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

const issueLinkTokenSchema = z.object({
  allowedEmail: z.string().email().optional().nullable(),
  expiresInHours: z.number().min(1).max(720).optional().default(72),
});

function sanitizeUser(u) {
  const out = u.toJSON();
  delete out.passwordHash;
  out.hasGoogleLinked = Boolean(u.googleSubject);
  delete out.googleSubject;
  return out;
}

export function createAdminRoutes(hindsightGateway) {
  const router = express.Router();

  router.get("/admin/users", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const filter = { hospitalId: req.user.hospitalId };
      if (req.query.role) {
        filter.role = z.enum(ROLES).parse(req.query.role);
      }
      const users = await User.find(filter)
        .select("-passwordHash")
        .sort({ createdAt: -1 });
      res.json({ items: users.map(sanitizeUser) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/admin/users", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const parsed = createUserSchema.parse(req.body);
      const email = parsed.email.trim().toLowerCase();
      const existing = await User.findOne({ hospitalId: req.user.hospitalId, email });
      if (existing) {
        throw new ApiError(409, "DUPLICATE_EMAIL", "User email already exists in this tenant");
      }

      let linkedPatientId = null;
      if (parsed.role === "PATIENT" && parsed.patientId) {
        const patient = await Patient.findOne({
          _id: parsed.patientId,
          hospitalId: req.user.hospitalId,
          deletedAt: null,
        });
        if (!patient) {
          throw new ApiError(404, "NOT_FOUND", "Target patient record not found in tenant");
        }
        const alreadyLinked = await User.findOne({ patientId: patient.id });
        if (alreadyLinked) {
          throw new ApiError(409, "PATIENT_ALREADY_CLAIMED", "Patient record is already linked to another user");
        }
        linkedPatientId = patient.id;
      }

      const passwordHash = await hashPassword(parsed.password);
      const user = await User.create({
        hospitalId: req.user.hospitalId,
        name: parsed.name.trim(),
        email,
        passwordHash,
        role: parsed.role,
        authProvider: "LOCAL",
        emailVerified: false,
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
        metadata: { role: user.role },
      });

      res.status(201).json(sanitizeUser(user));
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/admin/users/:userId",
    requireAuth,
    requireRoles("ADMIN"),
    async (req, res, next) => {
      try {
        const userId = uuidSchema.parse(req.params.userId);
        const parsed = updateUserSchema.parse(req.body);
        const target = await User.findById(userId);
        if (!target) {
          throw new ApiError(404, "NOT_FOUND", "User not found");
        }
        await assertTenantAccess(req.user, target.hospitalId, "USER", target.id);

        const prevRole = target.role;
        const prevActive = target.isActive;
        const wasPendingReconciliation = Boolean(target.pendingRoleReconciliation);

        if (parsed.role !== undefined) {
          target.role = parsed.role;
          target.pendingRoleReconciliation = false;
          if (parsed.role !== "PATIENT") {
            target.patientId = null;
          }
        }
        if (parsed.isActive !== undefined) target.isActive = parsed.isActive;
        if (parsed.name !== undefined) target.name = parsed.name.trim();
        await target.save();

        const roleChanged = parsed.role !== undefined && (parsed.role !== prevRole || wasPendingReconciliation);
        if (parsed.isActive === false || roleChanged) {
          await RefreshToken.updateMany(
            { userId: target.id, revokedAt: null },
            { $set: { revokedAt: new Date() } }
          );
        }

        if (roleChanged) {
          await recordAudit({
            hospitalId: req.user.hospitalId,
            actorId: req.user.id,
            action: wasPendingReconciliation ? "LEGACY_ROLE_RECONCILED" : "ROLE_CHANGED",
            resourceType: "USER",
            resourceId: target.id,
            outcome: "SUCCESS",
            metadata: { oldRole: prevRole || target.legacyRole, newRole: target.role },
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

        res.json(sanitizeUser(target));
      } catch (err) {
        next(err);
      }
    }
  );

  // Administrative patient record directory & link-token governance (no clinical details exposed)
  router.get("/admin/patients", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const patients = await Patient.find({ hospitalId: req.user.hospitalId, deletedAt: null })
        .sort({ createdAt: -1 })
        .limit(100);

      const patientIds = patients.map((p) => p.id);
      const [linkedUsers, activeTokens] = await Promise.all([
        User.find({ hospitalId: req.user.hospitalId, patientId: { $in: patientIds } }).select(
          "id name email patientId isActive"
        ),
        PatientLinkToken.find({
          hospitalId: req.user.hospitalId,
          patientId: { $in: patientIds },
          usedAt: null,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        }).sort({ createdAt: -1 }),
      ]);

      const userByPatient = new Map(linkedUsers.map((u) => [u.patientId, u]));
      const tokensByPatient = new Map();
      for (const tok of activeTokens) {
        const list = tokensByPatient.get(tok.patientId) || [];
        list.push({
          id: tok.id,
          allowedEmail: tok.allowedEmail,
          expiresAt: tok.expiresAt,
          createdAt: tok.createdAt,
        });
        tokensByPatient.set(tok.patientId, list);
      }

      res.json({
        items: patients.map((p) => {
          const linked = userByPatient.get(p.id);
          return {
            id: p.id,
            patientCode: p.patientCode,
            displayName: p.displayName,
            isSynthetic: p.isSynthetic,
            createdAt: p.createdAt,
            linkedAccount: linked
              ? { id: linked.id, name: linked.name, email: linked.email, isActive: linked.isActive }
              : null,
            activeLinkTokens: tokensByPatient.get(p.id) || [],
          };
        }),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/admin/patients/:patientId/link-token",
    requireAuth,
    requireRoles("ADMIN"),
    async (req, res, next) => {
      try {
        const patientId = uuidSchema.parse(req.params.patientId);
        const parsed = issueLinkTokenSchema.parse(req.body || {});
        const patient = await Patient.findOne({ _id: patientId, deletedAt: null });
        if (!patient) {
          throw new ApiError(404, "NOT_FOUND", "Patient not found");
        }
        await assertTenantAccess(req.user, patient.hospitalId, "PATIENT", patient.id);

        const existingUser = await User.findOne({ patientId: patient.id });
        if (existingUser) {
          throw new ApiError(409, "PATIENT_ALREADY_CLAIMED", "Patient record is already linked to a user account");
        }

        const rawToken = `MR-${crypto.randomBytes(18).toString("base64url")}`;
        const expiresAt = new Date(Date.now() + parsed.expiresInHours * 60 * 60 * 1000);

        const record = await PatientLinkToken.create({
          hospitalId: req.user.hospitalId,
          patientId: patient.id,
          tokenHash: hashToken(rawToken),
          issuedBy: req.user.id,
          allowedEmail: parsed.allowedEmail ? parsed.allowedEmail.trim().toLowerCase() : null,
          expiresAt,
        });

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "PATIENT_LINK_TOKEN_ISSUED",
          resourceType: "PATIENT",
          resourceId: patient.id,
          outcome: "SUCCESS",
          metadata: { tokenId: record.id, expiresAt: expiresAt.toISOString() },
        });

        res.status(201).json({
          id: record.id,
          patientId: patient.id,
          patientCode: patient.patientCode,
          allowedEmail: record.allowedEmail,
          expiresAt: record.expiresAt,
          token: rawToken,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    "/admin/patient-link-tokens/:tokenId",
    requireAuth,
    requireRoles("ADMIN"),
    async (req, res, next) => {
      try {
        const tokenId = uuidSchema.parse(req.params.tokenId);
        const tokenDoc = await PatientLinkToken.findById(tokenId);
        if (!tokenDoc) {
          throw new ApiError(404, "NOT_FOUND", "Link token not found");
        }
        await assertTenantAccess(req.user, tokenDoc.hospitalId, "PATIENT_LINK_TOKEN", tokenDoc.id);
        tokenDoc.revokedAt = new Date();
        await tokenDoc.save();

        await recordAudit({
          hospitalId: req.user.hospitalId,
          actorId: req.user.id,
          action: "PATIENT_LINK_TOKEN_REVOKED",
          resourceType: "PATIENT_LINK_TOKEN",
          resourceId: tokenDoc.id,
          outcome: "SUCCESS",
        });

        res.json({ id: tokenDoc.id, status: "revoked" });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/admin/memory-sync", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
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
  });

  router.post(
    "/admin/memory-sync/run",
    requireAuth,
    requireRoles("ADMIN"),
    async (req, res, next) => {
      try {
        const processed = await processPendingOutbox({
          hindsightGateway,
          batchSize: 25,
          hospitalId: req.user.hospitalId,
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
    async (req, res, next) => {
      try {
        const syncId = uuidSchema.parse(req.params.id);
        const job = await MemorySync.findById(syncId);
        if (!job) {
          throw new ApiError(404, "NOT_FOUND", "Memory sync record not found");
        }
        await assertTenantAccess(req.user, job.hospitalId, "MEMORY_SYNC", job.id);

        job.status = "RETRY";
        job.attempts = 0;
        job.processingStartedAt = null;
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

  router.get("/admin/system-health", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const [dbOk, hindsightStatus, syncCountsRaw, failedDocsCount, pendingDocsCount] =
        await Promise.all([
          checkDbHealth(),
          hindsightGateway.checkHealth(),
          MemorySync.aggregate([
            { $match: { hospitalId: req.user.hospitalId } },
            { $group: { _id: "$status", count: { $sum: 1 } } },
          ]),
          Document.countDocuments({ hospitalId: req.user.hospitalId, extractionStatus: "FAILED" }),
          Document.countDocuments({ hospitalId: req.user.hospitalId, verificationStatus: "PENDING_REVIEW" }),
        ]);

      const syncHealth = {};
      for (const row of syncCountsRaw) {
        syncHealth[row._id] = row.count;
      }

      res.json({
        api: "ok",
        database: dbOk ? "ok" : "unavailable",
        hindsight: hindsightStatus,
        syncHealth,
        failedExtractionsCount: failedDocsCount,
        pendingDocumentReviewsCount: pendingDocsCount,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
