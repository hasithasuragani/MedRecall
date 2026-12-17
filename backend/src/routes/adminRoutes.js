import express from "express";
import { z } from "zod";
import { assertTenantAccess, hashPassword, requireAuth, requireRoles } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { AuditLog, MemorySync, RefreshToken, ROLES, User } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { processPendingOutbox } from "../workers/memorySyncWorker.js";

const uuidSchema = z.string().uuid();

const createUserSchema = z.object({
  name: z.string().min(2).max(150),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(ROLES),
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

export function createAdminRoutes(hindsightGateway) {
  const router = express.Router();

  router.get("/admin/users", requireAuth, requireRoles("ADMIN"), async (req, res, next) => {
    try {
      const users = await User.find({ hospitalId: req.user.hospitalId })
        .select("-passwordHash")
        .sort({ createdAt: -1 });
      res.json({ items: users.map((u) => u.toJSON()) });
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

      const passwordHash = await hashPassword(parsed.password);
      const user = await User.create({
        hospitalId: req.user.hospitalId,
        name: parsed.name.trim(),
        email,
        passwordHash,
        role: parsed.role,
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

      const out = user.toJSON();
      delete out.passwordHash;
      res.status(201).json(out);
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

        if (parsed.role !== undefined) target.role = parsed.role;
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
        const processed = await processPendingOutbox({ hindsightGateway, batchSize: 25 });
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
    requireRoles("ADMIN", "SAFETY_REVIEWER"),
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
