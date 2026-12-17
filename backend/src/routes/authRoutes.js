import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import {
  formatAuthUser,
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
import {
  createOAuthStateAndUrl,
  exchangeGoogleAuthCode,
  isGoogleIdTokenConfigured,
  isGoogleOAuthCodeConfigured,
  signGoogleHandoffToken,
  signGoogleLinkTicket,
  verifyGoogleHandoffToken,
  verifyGoogleIdToken,
  verifyGoogleLinkTicket,
} from "../services/googleAuthService.js";
import { redeemPatientLinkTokenForUser, validatePatientLinkToken } from "../services/patientLinkService.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  hospitalId: z.string().uuid().optional(),
});

const registerPatientSchema = z.object({
  name: z.string().min(2).max(150),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  hospitalId: z.string().uuid().optional().nullable(),
  linkToken: z.string().max(64).optional().nullable(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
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

const updateProfileSchema = z.object({
  name: z.string().min(2).max(150),
});

const googleStartSchema = z.object({
  mode: z.enum(["login", "register"]).optional().default("login"),
  hospitalId: z.string().uuid().optional().nullable(),
  linkToken: z.string().max(64).optional().nullable(),
});

const googleIdTokenSchema = z.object({
  idToken: z.string().min(1),
  hospitalId: z.string().uuid().optional().nullable(),
  linkToken: z.string().max(64).optional().nullable(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
});

const confirmLinkSchema = z.object({
  linkTicket: z.string().min(1),
  password: z.string().min(1),
});

const completeHandoffSchema = z.object({
  handoff: z.string().min(1),
});

const usedHandoffJtis = new Set();

function parseCookieHeader(cookieHeader, targetName) {
  if (!cookieHeader) return null;
  const parts = String(cookieHeader).split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === targetName) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

async function resolveDefaultHospitalId(explicitHospitalId) {
  if (explicitHospitalId) {
    const hosp = await Hospital.findOne({ _id: explicitHospitalId, status: "ACTIVE" });
    if (!hosp) {
      throw new ApiError(400, "INVALID_HOSPITAL", "Selected hospital is unavailable");
    }
    return hosp.id;
  }
  const hospitals = await Hospital.find({ status: "ACTIVE" }).limit(2);
  if (hospitals.length === 1) {
    return hospitals[0].id;
  }
  throw new ApiError(
    400,
    "HOSPITAL_REQUIRED",
    "Please select your hospital or provide an administrator-issued linking code"
  );
}

async function issueSessionForUser(user) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  await persistRefreshToken(user, refreshToken);
  const hospital = await Hospital.findById(user.hospitalId);
  return {
    accessToken,
    refreshToken,
    tokenType: "Bearer",
    user: formatAuthUser(user, hospital?.name || null),
  };
}

async function resolveOrRegisterGoogleUser({
  googleUser,
  hospitalId = null,
  linkToken = null,
  dateOfBirth = null,
}) {
  // 1. Existing user already linked to this Google subject
  const bySubject = await User.findOne({ googleSubject: googleUser.sub });
  if (bySubject) {
    if (!bySubject.isActive) {
      throw new ApiError(401, "UNAUTHENTICATED", "Account is disabled");
    }
    if (
      bySubject.pendingRoleReconciliation ||
      !bySubject.role ||
      !ROLES.includes(bySubject.role)
    ) {
      throw new ApiError(
        403,
        "ACCOUNT_RECONCILIATION_REQUIRED",
        "Account role requires administrative reconciliation before sign-in"
      );
    }
    await recordAudit({
      hospitalId: bySubject.hospitalId,
      actorId: bySubject.id,
      action: "AUTH_GOOGLE_LOGIN",
      resourceType: "USER",
      resourceId: bySubject.id,
      outcome: "SUCCESS",
    });
    return { kind: "SESSION", session: await issueSessionForUser(bySubject) };
  }

  // 2. Check existing user by verified email
  const emailQuery = { email: googleUser.email };
  if (hospitalId) {
    emailQuery.hospitalId = hospitalId;
  }
  const candidates = await User.find(emailQuery);
  if (candidates.length > 1 && !hospitalId) {
    throw new ApiError(
      400,
      "TENANT_REQUIRED",
      "Multiple institutions match this email; please specify hospitalId"
    );
  }

  const existing = candidates[0];
  if (existing) {
    if (!existing.isActive) {
      throw new ApiError(401, "UNAUTHENTICATED", "Account is disabled");
    }
    if (
      existing.pendingRoleReconciliation ||
      !existing.role ||
      !ROLES.includes(existing.role)
    ) {
      throw new ApiError(
        403,
        "ACCOUNT_RECONCILIATION_REQUIRED",
        "Account role requires administrative reconciliation before sign-in"
      );
    }
    if (existing.googleSubject && existing.googleSubject !== googleUser.sub) {
      throw new ApiError(
        409,
        "GOOGLE_ACCOUNT_MISMATCH",
        "This email is already linked to a different Google account"
      );
    }

    // If account has a local password and no Google link yet, require password ownership verification
    if (existing.passwordHash && !existing.googleSubject) {
      const linkTicket = signGoogleLinkTicket({
        userId: existing.id,
        googleSubject: googleUser.sub,
        email: existing.email,
      });
      await recordAudit({
        hospitalId: existing.hospitalId,
        actorId: existing.id,
        action: "AUTH_GOOGLE_LINK_CHALLENGE",
        resourceType: "USER",
        resourceId: existing.id,
        outcome: "SUCCESS",
      });
      return {
        kind: "OWNERSHIP_VERIFICATION_REQUIRED",
        payload: {
          requiresOwnershipVerification: true,
          linkTicket,
          email: existing.email,
          hospitalId: existing.hospitalId,
          message:
            "An account with this email already exists. Enter your existing password once to verify ownership and link Google Sign-In.",
        },
      };
    }

    // Pre-provisioned passwordless Google account (e.g. Admin-created Google staff account)
    existing.googleSubject = googleUser.sub;
    existing.emailVerified = true;
    existing.avatarUrl = googleUser.picture || existing.avatarUrl;
    if (existing.authProvider === "LOCAL") {
      existing.authProvider = "GOOGLE";
    }
    await existing.save();

    await recordAudit({
      hospitalId: existing.hospitalId,
      actorId: existing.id,
      action: "AUTH_GOOGLE_LOGIN",
      resourceType: "USER",
      resourceId: existing.id,
      outcome: "SUCCESS",
      metadata: { firstGoogleLink: true },
    });
    return { kind: "SESSION", session: await issueSessionForUser(existing) };
  }

  // 3. No existing user -> ONLY allow creating a new PATIENT account (never elevated roles)
  let targetHospitalId = hospitalId || null;
  let validatedLink = null;
  if (linkToken) {
    validatedLink = await validatePatientLinkToken({
      rawToken: linkToken,
      hospitalId: targetHospitalId,
      dateOfBirth,
    });
    targetHospitalId = validatedLink.patient.hospitalId;
  } else {
    targetHospitalId = await resolveDefaultHospitalId(targetHospitalId);
  }

  const patientUser = await User.create({
    hospitalId: targetHospitalId,
    name: googleUser.name,
    email: googleUser.email,
    passwordHash: null,
    googleSubject: googleUser.sub,
    authProvider: "GOOGLE",
    emailVerified: true,
    avatarUrl: googleUser.picture,
    role: "PATIENT",
    patientId: null,
    isActive: true,
  });

  if (linkToken) {
    try {
      await redeemPatientLinkTokenForUser({
        rawToken: linkToken,
        user: patientUser,
        dateOfBirth,
      });
    } catch (err) {
      await User.deleteOne({ _id: patientUser.id });
      throw err;
    }
  }

  await recordAudit({
    hospitalId: patientUser.hospitalId,
    actorId: patientUser.id,
    action: "PATIENT_REGISTERED_GOOGLE",
    resourceType: "USER",
    resourceId: patientUser.id,
    outcome: "SUCCESS",
    metadata: { linked: Boolean(patientUser.patientId) },
  });

  return { kind: "SESSION", session: await issueSessionForUser(patientUser) };
}

export function createAuthRoutes({ googleOAuthClient = null } = {}) {
  const router = express.Router();

  const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.nodeEnv === "test" ? 1000 : 20,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new ApiError(429, "RATE_LIMITED", "Too many login attempts; please try again shortly"));
    },
  });

  router.get("/auth/hospitals", async (_req, res, next) => {
    try {
      const hospitals = await Hospital.find({ status: "ACTIVE" }).sort({ name: 1 });
      res.json({
        items: hospitals.map((h) => ({ id: h.id, name: h.name })),
      });
    } catch (err) {
      next(err);
    }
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

      if (user.pendingRoleReconciliation || !user.role || !ROLES.includes(user.role)) {
        await recordAudit({
          hospitalId: user.hospitalId,
          actorId: user.id,
          action: "AUTH_LOGIN",
          resourceType: "USER",
          resourceId: user.id,
          outcome: "DENIED",
          metadata: { reason: "ACCOUNT_RECONCILIATION_REQUIRED" },
        });
        throw new ApiError(
          403,
          "ACCOUNT_RECONCILIATION_REQUIRED",
          "Account role requires administrative reconciliation before login"
        );
      }

      if (!user.passwordHash) {
        throw new ApiError(
          401,
          "GOOGLE_AUTH_REQUIRED",
          "This account uses Google Sign-In. Please continue with Google."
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

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "AUTH_LOGIN",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
      });

      res.json(await issueSessionForUser(user));
    } catch (err) {
      next(err);
    }
  });

  // Public registration: strictly creates PATIENT accounts only
  router.post("/auth/register", loginLimiter, async (req, res, next) => {
    try {
      // Never allow elevated role injection
      if (req.body?.role && req.body.role !== "PATIENT") {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Public registration is restricted to PATIENT accounts. Staff accounts must be provisioned by an administrator."
        );
      }

      const parsed = registerPatientSchema.parse(req.body);
      const email = parsed.email.trim().toLowerCase();

      let targetHospitalId = parsed.hospitalId || null;
      if (parsed.linkToken) {
        const validated = await validatePatientLinkToken({
          rawToken: parsed.linkToken,
          hospitalId: targetHospitalId,
          dateOfBirth: parsed.dateOfBirth,
        });
        targetHospitalId = validated.patient.hospitalId;
      } else {
        targetHospitalId = await resolveDefaultHospitalId(targetHospitalId);
      }

      const existing = await User.findOne({ hospitalId: targetHospitalId, email });
      if (existing) {
        throw new ApiError(409, "DUPLICATE_EMAIL", "An account with this email already exists");
      }

      const passwordHash = await hashPassword(parsed.password);
      const user = await User.create({
        hospitalId: targetHospitalId,
        name: parsed.name.trim(),
        email,
        passwordHash,
        authProvider: "LOCAL",
        emailVerified: false,
        role: "PATIENT",
        patientId: null,
        isActive: true,
      });

      if (parsed.linkToken) {
        try {
          await redeemPatientLinkTokenForUser({
            rawToken: parsed.linkToken,
            user,
            dateOfBirth: parsed.dateOfBirth,
          });
        } catch (err) {
          await User.deleteOne({ _id: user.id });
          throw err;
        }
      }

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "PATIENT_REGISTERED_LOCAL",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
        metadata: { linked: Boolean(user.patientId) },
      });

      res.status(201).json(await issueSessionForUser(user));
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/google/config", (_req, res) => {
    res.json({
      configured: isGoogleOAuthCodeConfigured(),
      idTokenConfigured: isGoogleIdTokenConfigured(),
      clientId: env.googleClientId || null,
    });
  });

  router.post("/auth/google/start", loginLimiter, (req, res, next) => {
    try {
      const parsed = googleStartSchema.parse(req.body || {});
      const { authUrl, state, csrfCookieValue } = createOAuthStateAndUrl({
        mode: parsed.mode,
        hospitalId: parsed.hospitalId || null,
        linkToken: parsed.linkToken || null,
        oauthClient: googleOAuthClient,
      });

      res.cookie("medrecall_oauth_csrf", csrfCookieValue, {
        httpOnly: true,
        sameSite: "lax",
        secure: env.nodeEnv === "production",
        maxAge: 10 * 60 * 1000,
        path: "/api/v1/auth/google",
      });

      res.json({ authUrl, state });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/google/callback", async (req, res) => {
    try {
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const csrfCookie = parseCookieHeader(req.headers.cookie, "medrecall_oauth_csrf");

      const { googleUser, statePayload } = await exchangeGoogleAuthCode({
        code,
        state,
        csrfCookie,
        oauthClient: googleOAuthClient,
      });

      res.clearCookie("medrecall_oauth_csrf", { path: "/api/v1/auth/google" });

      const outcome = await resolveOrRegisterGoogleUser({
        googleUser,
        hospitalId: statePayload.hospitalId || null,
        linkToken: statePayload.linkToken || null,
      });

      const handoff =
        outcome.kind === "SESSION"
          ? signGoogleHandoffToken({
              kind: "SESSION",
              userId: outcome.session.user.id,
            })
          : signGoogleHandoffToken({
              kind: "OWNERSHIP_VERIFICATION_REQUIRED",
              payload: outcome.payload,
            });

      res.redirect(`${env.frontendUrl}/auth/google/callback?handoff=${encodeURIComponent(handoff)}`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Google authentication failed";
      res.redirect(
        `${env.frontendUrl}/auth/google/callback?error=${encodeURIComponent(msg)}`
      );
    }
  });

  router.post("/auth/google/complete", async (req, res, next) => {
    try {
      const parsed = completeHandoffSchema.parse(req.body);
      const payload = verifyGoogleHandoffToken(parsed.handoff);
      if (usedHandoffJtis.has(payload.jti)) {
        throw new ApiError(401, "INVALID_OAUTH_HANDOFF", "Google sign-in handoff already consumed");
      }
      usedHandoffJtis.add(payload.jti);

      if (payload.kind === "OWNERSHIP_VERIFICATION_REQUIRED") {
        return res.json(payload.payload);
      }

      const user = await User.findById(payload.userId);
      if (!user || !user.isActive) {
        throw new ApiError(401, "UNAUTHENTICATED", "User account unavailable");
      }
      return res.json(await issueSessionForUser(user));
    } catch (err) {
      next(err);
    }
  });

  // Direct ID-token Google Sign-In (for Google Identity Services or API clients)
  router.post("/auth/google", loginLimiter, async (req, res, next) => {
    try {
      const parsed = googleIdTokenSchema.parse(req.body);
      const googleUser = await verifyGoogleIdToken(parsed.idToken, {
        oauthClient: googleOAuthClient,
      });

      const outcome = await resolveOrRegisterGoogleUser({
        googleUser,
        hospitalId: parsed.hospitalId || null,
        linkToken: parsed.linkToken || null,
        dateOfBirth: parsed.dateOfBirth || null,
      });

      if (outcome.kind === "OWNERSHIP_VERIFICATION_REQUIRED") {
        return res.status(200).json(outcome.payload);
      }
      return res.json(outcome.session);
    } catch (err) {
      next(err);
    }
  });

  // Safe linking for existing password accounts after verifying password ownership
  router.post("/auth/google/confirm-link", loginLimiter, async (req, res, next) => {
    try {
      const parsed = confirmLinkSchema.parse(req.body);
      const ticket = verifyGoogleLinkTicket(parsed.linkTicket);

      const user = await User.findById(ticket.userId);
      if (!user || !user.isActive) {
        throw new ApiError(401, "UNAUTHENTICATED", "Account unavailable");
      }
      if (user.email !== ticket.email) {
        throw new ApiError(403, "FORBIDDEN", "Account email mismatch");
      }

      const passwordValid = await verifyPassword(parsed.password, user.passwordHash);
      if (!passwordValid) {
        await recordAudit({
          hospitalId: user.hospitalId,
          actorId: user.id,
          action: "AUTH_GOOGLE_LINK_CONFIRMED",
          resourceType: "USER",
          resourceId: user.id,
          outcome: "FAILURE",
        });
        throw new ApiError(401, "INVALID_CREDENTIALS", "Password verification failed");
      }

      const duplicateSubject = await User.findOne({
        googleSubject: ticket.googleSubject,
        _id: { $ne: user.id },
      });
      if (duplicateSubject) {
        throw new ApiError(
          409,
          "GOOGLE_ALREADY_LINKED",
          "This Google account is already linked to another user"
        );
      }

      user.googleSubject = ticket.googleSubject;
      user.emailVerified = true;
      user.authProvider = user.passwordHash ? "BOTH" : "GOOGLE";
      await user.save();

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "AUTH_GOOGLE_LINK_CONFIRMED",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
      });

      res.json(await issueSessionForUser(user));
    } catch (err) {
      next(err);
    }
  });

  // Authenticated Google link from user profile
  router.post("/auth/google/link", requireAuth, async (req, res, next) => {
    try {
      const parsed = z.object({ idToken: z.string().min(1) }).parse(req.body);
      const googleUser = await verifyGoogleIdToken(parsed.idToken, {
        oauthClient: googleOAuthClient,
      });

      const user = await User.findById(req.user.id);
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

      if (googleUser.email !== user.email) {
        throw new ApiError(
          403,
          "EMAIL_MISMATCH",
          "Google account email must match your MedRecall account email"
        );
      }

      const existingSubject = await User.findOne({
        googleSubject: googleUser.sub,
        _id: { $ne: user.id },
      });
      if (existingSubject) {
        throw new ApiError(409, "GOOGLE_ALREADY_LINKED", "Google account already linked elsewhere");
      }

      user.googleSubject = googleUser.sub;
      user.emailVerified = true;
      user.avatarUrl = googleUser.picture || user.avatarUrl;
      user.authProvider = user.passwordHash ? "BOTH" : "GOOGLE";
      await user.save();

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "AUTH_GOOGLE_LINKED",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
      });

      const hospital = await Hospital.findById(user.hospitalId);
      res.json(formatAuthUser(user, hospital?.name || null));
    } catch (err) {
      next(err);
    }
  });

  // Authenticated Google unlink (requires local password so user is never locked out)
  router.post("/auth/google/unlink", requireAuth, async (req, res, next) => {
    try {
      const user = await User.findById(req.user.id);
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

      if (!user.passwordHash) {
        throw new ApiError(
          400,
          "PASSWORD_REQUIRED_BEFORE_UNLINK",
          "Set a local password before unlinking Google Sign-In so you do not lose account access"
        );
      }

      user.googleSubject = null;
      user.authProvider = "LOCAL";
      await user.save();

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "AUTH_GOOGLE_UNLINKED",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
      });

      const hospital = await Hospital.findById(user.hospitalId);
      res.json(formatAuthUser(user, hospital?.name || null));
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
      if (
        !user ||
        !user.isActive ||
        user.pendingRoleReconciliation ||
        !user.role ||
        user.hospitalId !== payload.hospitalId
      ) {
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

      // If Google-only account setting an initial local password, allow if currentPassword is not required?
      // Keep strict check when passwordHash exists; allow setting initial password when !user.passwordHash
      if (user.passwordHash) {
        const ok = await verifyPassword(parsed.currentPassword, user.passwordHash);
        if (!ok) {
          throw new ApiError(401, "INVALID_CREDENTIALS", "Current password is incorrect");
        }
      }

      user.passwordHash = await hashPassword(parsed.newPassword);
      user.authProvider = user.googleSubject ? "BOTH" : "LOCAL";
      await user.save();

      await RefreshToken.updateMany(
        { userId: user.id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );

      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: user.id,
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
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");
      res.json(formatAuthUser(user, hospital?.name || null));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/me", requireAuth, async (req, res, next) => {
    try {
      const parsed = updateProfileSchema.parse(req.body);
      const user = await User.findById(req.user.id);
      if (!user) throw new ApiError(404, "NOT_FOUND", "User not found");

      user.name = parsed.name.trim();
      await user.save();

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "PROFILE_UPDATED",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
      });

      const hospital = await Hospital.findById(user.hospitalId);
      res.json(formatAuthUser(user, hospital?.name || null));
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export default createAuthRoutes();
