import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  hashPassword,
  hashToken,
  persistRefreshToken,
  requireAuth,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
} from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { Hospital, RefreshToken, User } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";

const router = express.Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  hospitalId: z.string().uuid().optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

const logoutSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many login attempts; please try again shortly"));
  },
});

router.post("/auth/login", loginLimiter, async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const normalizedEmail = parsed.email.trim().toLowerCase();

    const query = { email: normalizedEmail };
    if (parsed.hospitalId) {
      query.hospitalId = parsed.hospitalId;
    }

    const candidates = await User.find(query);
    if (candidates.length > 1 && !parsed.hospitalId) {
      throw new ApiError(
        400,
        "TENANT_REQUIRED",
        "Multiple institutions match this email; please specify hospitalId"
      );
    }

    const user = candidates[0];
    if (!user || !user.isActive) {
      await recordAudit({
        hospitalId: user?.hospitalId || parsed.hospitalId || null,
        actorId: user?.id || null,
        action: "AUTH_LOGIN",
        resourceType: "USER",
        resourceId: user?.id || null,
        outcome: "FAILURE",
      });
      throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const passwordValid = await verifyPassword(parsed.password, user.passwordHash);
    if (!passwordValid) {
      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "AUTH_LOGIN",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "FAILURE",
      });
      throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    await persistRefreshToken(user, refreshToken);
    const hospital = await Hospital.findById(user.hospitalId);

    await recordAudit({
      hospitalId: user.hospitalId,
      actorId: user.id,
      action: "AUTH_LOGIN",
      resourceType: "USER",
      resourceId: user.id,
      outcome: "SUCCESS",
    });

    res.json({
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      user: {
        id: user.id,
        hospitalId: user.hospitalId,
        hospitalName: hospital?.name || null,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/refresh", async (req, res, next) => {
  try {
    const parsed = refreshSchema.parse(req.body);
    const payload = verifyRefreshToken(parsed.refreshToken);
    const tokenRecord = await RefreshToken.findOne({
      tokenHash: hashToken(parsed.refreshToken),
      userId: payload.sub,
      revokedAt: null,
    });
    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      throw new ApiError(401, "INVALID_TOKEN", "Refresh session revoked or expired");
    }

    const user = await User.findById(payload.sub);
    if (!user || !user.isActive || user.hospitalId !== payload.hospitalId) {
      throw new ApiError(401, "INVALID_TOKEN", "Account unavailable for token refresh");
    }

    const accessToken = signAccessToken(user);
    res.json({
      accessToken,
      tokenType: "Bearer",
    });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/logout", requireAuth, async (req, res, next) => {
  try {
    const parsed = logoutSchema.parse(req.body || {});
    if (parsed.refreshToken) {
      await RefreshToken.updateMany(
        { userId: req.user.id, tokenHash: hashToken(parsed.refreshToken), revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    } else {
      await RefreshToken.updateMany(
        { userId: req.user.id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    await recordAudit({
      hospitalId: req.user.hospitalId,
      actorId: req.user.id,
      action: "AUTH_LOGOUT",
      resourceType: "USER",
      resourceId: req.user.id,
      outcome: "SUCCESS",
    });

    res.json({ status: "logged_out" });
  } catch (err) {
    next(err);
  }
});

router.post("/auth/change-password", requireAuth, async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.parse(req.body);
    const user = await User.findById(req.user.id);
    if (!user) {
      throw new ApiError(404, "NOT_FOUND", "User not found");
    }

    const ok = await verifyPassword(parsed.currentPassword, user.passwordHash);
    if (!ok) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Current password is incorrect");
    }

    user.passwordHash = await hashPassword(parsed.newPassword);
    await user.save();

    await RefreshToken.updateMany(
      { userId: user.id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await recordAudit({
      hospitalId: req.user.hospitalId,
      actorId: req.user.id,
      action: "PASSWORD_CHANGED",
      resourceType: "USER",
      resourceId: user.id,
      outcome: "SUCCESS",
    });

    res.json({ status: "password_updated" });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const hospital = await Hospital.findById(req.user.hospitalId);
    res.json({
      id: req.user.id,
      hospitalId: req.user.hospitalId,
      hospitalName: hospital?.name || null,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
