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
import { Hospital, RefreshToken, ROLES, User } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { GoogleOAuthService, OAUTH_TX_COOKIE } from "../services/googleOAuthService.js";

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

const googleExchangeSchema = z.object({
  code: z.string().min(1),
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

const tokenSensitivityLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === "test" ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, _res, next) => {
    next(new ApiError(429, "RATE_LIMITED", "Too many authentication token requests; try again shortly"));
  },
});

function serializeAuthUser(user, hospital) {
  return {
    id: user.id,
    hospitalId: user.hospitalId,
    hospitalName: hospital?.name || null,
    name: user.name,
    email: user.email,
    role: user.role,
    patientId: user.patientId || null,
    authProvider: user.authProvider || "LOCAL",
    emailVerified: Boolean(user.emailVerified),
    hasGoogleLinked: Boolean(user.googleSubject),
    hasPassword: Boolean(user.passwordHash),
    avatarUrl: user.avatarUrl || null,
  };
}

function setOAuthTxCookie(res, cookieValue) {
  res.cookie(OAUTH_TX_COOKIE, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    maxAge: 10 * 60 * 1000,
    path: "/api/v1/auth/google",
  });
}

export function createAuthRoutes(googleOAuthService = new GoogleOAuthService()) {
  const router = express.Router();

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

      if (user.pendingRoleReconciliation || !user.role || !ROLES.includes(user.role)) {
        await recordAudit({
          hospitalId: user.hospitalId,
          actorId: user.id,
          action: "AUTH_LOGIN",
          resourceType: "USER",
          resourceId: user.id,
          outcome: "DENIED",
          metadata: { reason: "ROLE_RECONCILIATION_REQUIRED" },
        });
        throw new ApiError(
          403,
          "ROLE_RECONCILIATION_REQUIRED",
          "Account requires administrative role assignment before sign-in"
        );
      }

      if (!user.passwordHash) {
        await recordAudit({
          hospitalId: user.hospitalId,
          actorId: user.id,
          action: "AUTH_LOGIN",
          resourceType: "USER",
          resourceId: user.id,
          outcome: "FAILURE",
          metadata: { reason: "GOOGLE_ONLY_ACCOUNT" },
        });
        throw new ApiError(
          401,
          "INVALID_CREDENTIALS",
          "This account uses Google sign-in. Continue with Google to sign in."
        );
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

      user.lastLoginAt = new Date();
      await user.save();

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
        metadata: { role: user.role },
      });

      res.json({
        accessToken,
        refreshToken,
        tokenType: "Bearer",
        user: serializeAuthUser(user, hospital),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/google/status", (_req, res) => {
    res.json({
      configured: googleOAuthService.isConfigured(),
      callbackUrl: env.googleCallbackUrl,
    });
  });

  router.get("/auth/google/start", (req, res, next) => {
    try {
      if (!googleOAuthService.isConfigured()) {
        if (req.query.format === "json") {
          throw new ApiError(
            503,
            "GOOGLE_OAUTH_NOT_CONFIGURED",
            "Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL."
          );
        }
        return res.redirect(`${env.frontendUrl}/login?oauth_error=GOOGLE_OAUTH_NOT_CONFIGURED`);
      }

      const { authUrl, cookieValue } = googleOAuthService.createAuthorizationStart({ mode: "login" });
      setOAuthTxCookie(res, cookieValue);
      if (req.query.format === "json") {
        return res.json({ authUrl });
      }
      return res.redirect(authUrl);
    } catch (err) {
      return next(err);
    }
  });

  router.post("/auth/google/link/start", requireAuth, (req, res, next) => {
    try {
      const { authUrl, cookieValue } = googleOAuthService.createAuthorizationStart({
        mode: "link",
        linkUserId: req.user.id,
      });
      setOAuthTxCookie(res, cookieValue);
      res.json({ authUrl });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/google/callback", async (req, res) => {
    const clearCookie = () =>
      res.clearCookie(OAUTH_TX_COOKIE, { path: "/api/v1/auth/google" });

    try {
      if (req.query.error) {
        clearCookie();
        const code = String(req.query.error).slice(0, 64);
        return res.redirect(
          `${env.frontendUrl}/login?oauth_error=${encodeURIComponent(code)}`
        );
      }

      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";

      const verified = await googleOAuthService.verifyAndConsumeCallback({
        code,
        state,
        cookieHeader: req.headers.cookie,
      });

      const resolved = await googleOAuthService.resolveUserFromGoogleProfile(verified);
      clearCookie();

      if (verified.mode === "link") {
        const dest = resolved.user.role === "PATIENT" ? "/patient/account" : "/profile";
        return res.redirect(`${env.frontendUrl}${dest}?oauth_linked=1`);
      }

      const exchangeCode = googleOAuthService.createExchangeCode({
        userId: resolved.user.id,
        isNewPatient: resolved.isNewPatient,
      });

      return res.redirect(
        `${env.frontendUrl}/login?oauth_code=${encodeURIComponent(exchangeCode)}`
      );
    } catch (err) {
      clearCookie();
      const errCode = err instanceof ApiError ? err.code : "GOOGLE_AUTH_FAILED";
      const errMsg = err instanceof ApiError ? err.message : "Google authentication failed";
      if (req.query.format === "json") {
        const status = err instanceof ApiError ? err.statusCode : 401;
        return res.status(status).json({ error: { code: errCode, message: errMsg } });
      }
      return res.redirect(
        `${env.frontendUrl}/login?oauth_error=${encodeURIComponent(errCode)}&oauth_message=${encodeURIComponent(errMsg)}`
      );
    }
  });

  router.post("/auth/google/exchange", loginLimiter, async (req, res, next) => {
    try {
      const parsed = googleExchangeSchema.parse(req.body);
      const { userId, isNewPatient } = googleOAuthService.consumeExchangeCode(parsed.code);

      const user = await User.findById(userId);
      if (!user || !user.isActive || user.pendingRoleReconciliation || !ROLES.includes(user.role)) {
        throw new ApiError(401, "UNAUTHENTICATED", "Account unavailable for sign-in");
      }

      const accessToken = signAccessToken(user);
      const refreshToken = signRefreshToken(user);
      await persistRefreshToken(user, refreshToken);
      const hospital = await Hospital.findById(user.hospitalId);

      res.json({
        accessToken,
        refreshToken,
        tokenType: "Bearer",
        isNewPatient,
        user: serializeAuthUser(user, hospital),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/refresh", tokenSensitivityLimiter, async (req, res, next) => {
    try {
      const parsed = refreshSchema.parse(req.body);
      const payload = verifyRefreshToken(parsed.refreshToken);
      const now = new Date();
      const tokenHash = hashToken(parsed.refreshToken);
      const existingRecord = await RefreshToken.findOne({
        tokenHash,
        userId: payload.sub,
        revokedAt: null,
      });
      if (!existingRecord || existingRecord.expiresAt < now) {
        throw new ApiError(401, "INVALID_TOKEN", "Refresh session revoked or expired");
      }

      const user = await User.findById(payload.sub);
      if (
        !user ||
        !user.isActive ||
        user.pendingRoleReconciliation ||
        !ROLES.includes(user.role) ||
        user.hospitalId !== payload.hospitalId
      ) {
        throw new ApiError(401, "INVALID_TOKEN", "Account unavailable for token refresh");
      }

      // Rotate refresh token atomically so replay of the old token is rejected.
      const consumed = await RefreshToken.findOneAndUpdate(
        { _id: existingRecord.id, revokedAt: null },
        { $set: { revokedAt: now } },
        { new: true }
      );
      if (!consumed) {
        throw new ApiError(401, "INVALID_TOKEN", "Refresh session already rotated or revoked");
      }

      const accessToken = signAccessToken(user);
      const refreshToken = signRefreshToken(user);
      await persistRefreshToken(user, refreshToken);

      res.json({
        accessToken,
        refreshToken,
        tokenType: "Bearer",
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/logout", async (req, res, next) => {
    try {
      const parsed = logoutSchema.parse(req.body || {});
      const authHeader = req.header("Authorization") || "";
      const hasBearer = authHeader.startsWith("Bearer ");

      if (hasBearer) {
        try {
          await new Promise((resolve, reject) => {
            requireAuth(req, res, (err) => (err ? reject(err) : resolve()));
          });
        } catch (authErr) {
          // If the access token is expired, allow explicit refreshToken-authenticated logout.
          if (!parsed.refreshToken) {
            throw authErr;
          }
        }
      }

      if (req.user) {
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

        return res.json({ status: "logged_out" });
      }

      if (!parsed.refreshToken) {
        throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
      }

      const refreshPayload = verifyRefreshToken(parsed.refreshToken);
      await RefreshToken.updateMany(
        {
          userId: refreshPayload.sub,
          tokenHash: hashToken(parsed.refreshToken),
          revokedAt: null,
        },
        { $set: { revokedAt: new Date() } }
      );
      await recordAudit({
        hospitalId: refreshPayload.hospitalId || null,
        actorId: refreshPayload.sub,
        action: "AUTH_LOGOUT",
        resourceType: "USER",
        resourceId: refreshPayload.sub,
        outcome: "SUCCESS",
      });

      res.json({ status: "logged_out" });
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/change-password", requireAuth, tokenSensitivityLimiter, async (req, res, next) => {
    try {
      const parsed = changePasswordSchema.parse(req.body);
      const user = await User.findById(req.user.id);
      if (!user) {
        throw new ApiError(404, "NOT_FOUND", "User not found");
      }
      if (!user.passwordHash) {
        throw new ApiError(
          400,
          "NO_LOCAL_PASSWORD",
          "Password change is unavailable for Google-only accounts"
        );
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
      const [user, hospital] = await Promise.all([
        User.findById(req.user.id),
        Hospital.findById(req.user.hospitalId),
      ]);
      if (!user) {
        throw new ApiError(404, "NOT_FOUND", "User not found");
      }
      res.json(serializeAuthUser(user, hospital));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export default createAuthRoutes();
