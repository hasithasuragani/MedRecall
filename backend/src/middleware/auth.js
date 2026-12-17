import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { getPermissionsForRole, hasPermission } from "../config/permissions.js";
import { Patient, RefreshToken, ROLES, User } from "../models/index.js";
import { recordAudit } from "../services/auditService.js";
import { ApiError } from "./errorHandler.js";

export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export async function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, 10);
}

export async function verifyPassword(plainPassword, passwordHash) {
  if (!passwordHash) return false;
  return bcrypt.compare(plainPassword, passwordHash);
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      hospitalId: user.hospitalId,
      role: user.role,
      patientId: user.patientId || null,
      type: "access",
    },
    env.jwtAccessSecret,
    { expiresIn: `${env.accessTokenExpireMinutes}m` }
  );
}

export function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      hospitalId: user.hospitalId,
      type: "refresh",
      jti: crypto.randomUUID(),
    },
    env.jwtRefreshSecret,
    { expiresIn: `${env.refreshTokenExpireDays}d` }
  );
}

export async function persistRefreshToken(user, refreshToken) {
  const expiresAt = new Date(Date.now() + env.refreshTokenExpireDays * 24 * 60 * 60 * 1000);
  await RefreshToken.create({
    userId: user.id,
    hospitalId: user.hospitalId,
    tokenHash: hashToken(refreshToken),
    expiresAt,
  });
}

export function verifyRefreshToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtRefreshSecret);
    if (payload.type !== "refresh") {
      throw new Error("Invalid token type");
    }
    return payload;
  } catch {
    throw new ApiError(401, "INVALID_TOKEN", "Invalid or expired refresh token");
  }
}

export function formatAuthUser(user, hospitalName = null) {
  return {
    id: user.id,
    hospitalId: user.hospitalId,
    hospitalName,
    name: user.name,
    email: user.email,
    role: user.role,
    permissions: getPermissionsForRole(user.role),
    patientId: user.patientId || null,
    authProvider: user.authProvider || "LOCAL",
    emailVerified: Boolean(user.emailVerified),
    googleLinked: Boolean(user.googleSubject),
    hasPassword: Boolean(user.passwordHash),
    avatarUrl: user.avatarUrl || null,
  };
}

export async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.header("Authorization") || "";
    const [scheme, token] = authHeader.split(" ");
    if (scheme !== "Bearer" || !token) {
      throw new ApiError(401, "UNAUTHENTICATED", "Authentication required");
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtAccessSecret);
    } catch {
      throw new ApiError(401, "INVALID_TOKEN", "Invalid or expired access token");
    }

    if (payload.type !== "access" || !payload.sub) {
      throw new ApiError(401, "INVALID_TOKEN", "Invalid access token");
    }

    const user = await User.findById(payload.sub);
    if (!user || !user.isActive) {
      throw new ApiError(401, "UNAUTHENTICATED", "Account inactive or unavailable");
    }
    if (user.pendingRoleReconciliation || !user.role || !ROLES.includes(user.role)) {
      throw new ApiError(
        403,
        "ACCOUNT_RECONCILIATION_REQUIRED",
        "Account role requires administrative reconciliation"
      );
    }

    req.user = {
      id: user.id,
      hospitalId: user.hospitalId,
      role: user.role,
      permissions: getPermissionsForRole(user.role),
      patientId: user.patientId || null,
      authProvider: user.authProvider || "LOCAL",
      emailVerified: Boolean(user.emailVerified),
      name: user.name,
      email: user.email,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowedRoles) {
  return async (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
    }
    if (!allowedRoles.includes(req.user.role)) {
      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "ACCESS_DENIED_ROLE",
        resourceType: "ENDPOINT",
        resourceId: req.path,
        outcome: "DENIED",
        metadata: { role: req.user.role, requiredRoles: allowedRoles },
      });
      return next(new ApiError(403, "FORBIDDEN", "Insufficient role permissions"));
    }
    return next();
  };
}

export function requirePermissions(...requiredPermissions) {
  return async (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, "UNAUTHENTICATED", "Authentication required"));
    }
    const ok = requiredPermissions.every((perm) => hasPermission(req.user.role, perm));
    if (!ok) {
      await recordAudit({
        hospitalId: req.user.hospitalId,
        actorId: req.user.id,
        action: "ACCESS_DENIED_PERMISSION",
        resourceType: "ENDPOINT",
        resourceId: req.path,
        outcome: "DENIED",
        metadata: { role: req.user.role, requiredPermissions },
      });
      return next(new ApiError(403, "FORBIDDEN", "Missing required permission"));
    }
    return next();
  };
}

export async function requireLinkedPatient(req, _res, next) {
  try {
    if (!req.user || req.user.role !== "PATIENT") {
      return next(new ApiError(403, "FORBIDDEN", "Patient portal access only"));
    }
    if (!req.user.patientId) {
      return next(
        new ApiError(
          403,
          "PATIENT_NOT_LINKED",
          "Account must be linked to an authorized patient record using an administrator-issued linking code"
        )
      );
    }

    const patient = await Patient.findOne({
      _id: req.user.patientId,
      hospitalId: req.user.hospitalId,
      deletedAt: null,
    });
    if (!patient) {
      return next(
        new ApiError(
          403,
          "PATIENT_NOT_LINKED",
          "Linked patient record is inactive or unavailable"
        )
      );
    }

    req.linkedPatient = patient;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function assertTenantAccess(reqUser, resourceHospitalId, resourceType, resourceId) {
  if (reqUser.hospitalId !== resourceHospitalId) {
    await recordAudit({
      hospitalId: reqUser.hospitalId,
      actorId: reqUser.id,
      action: "CROSS_TENANT_ACCESS_DENIED",
      resourceType,
      resourceId,
      outcome: "DENIED",
    });
    throw new ApiError(403, "FORBIDDEN", "Access denied for this tenant resource");
  }
}

export async function assertPatientSelfAccess(reqUser, targetPatientId, resourceType, resourceId) {
  if (!reqUser.patientId || reqUser.patientId !== targetPatientId) {
    await recordAudit({
      hospitalId: reqUser.hospitalId,
      actorId: reqUser.id,
      action: "PATIENT_IDOR_ACCESS_DENIED",
      resourceType,
      resourceId,
      outcome: "DENIED",
    });
    throw new ApiError(403, "FORBIDDEN", "Patients may only access their own authorized records");
  }
}
