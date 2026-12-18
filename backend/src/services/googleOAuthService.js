import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";
import { ApiError } from "../middleware/errorHandler.js";
import { Hospital, User } from "../models/index.js";
import { recordAudit } from "./auditService.js";

const VALID_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const TX_TTL_MS = 10 * 60 * 1000;
const EXCHANGE_TTL_MS = 60 * 1000;

export const OAUTH_TX_COOKIE = "medrecall_oauth_tx";

function base64Url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function sha256Base64Url(value) {
  return base64Url(crypto.createHash("sha256").update(value).digest());
}

function signCookieValue(payloadJson) {
  const encoded = base64Url(Buffer.from(JSON.stringify(payloadJson), "utf8"));
  const sig = base64Url(
    crypto.createHmac("sha256", env.jwtAccessSecret).update(encoded).digest()
  );
  return `${encoded}.${sig}`;
}

function verifyCookieValue(raw) {
  if (!raw || typeof raw !== "string") return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = base64Url(
    crypto.createHmac("sha256", env.jwtAccessSecret).update(encoded).digest()
  );
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export class GoogleOAuthService {
  constructor({
    clientId = env.googleClientId,
    clientSecret = env.googleClientSecret,
    callbackUrl = env.googleCallbackUrl,
    oauthClient = null,
  } = {}) {
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.callbackUrl = callbackUrl;
    this._customClient = oauthClient;
    this.pendingTransactions = new Map();
    this.pendingExchanges = new Map();
  }

  isConfigured() {
    if (this._customClient) return true;
    return Boolean(this.clientId && this.clientSecret && this.callbackUrl);
  }

  _getClient() {
    if (this._customClient) return this._customClient;
    if (!this.isConfigured()) {
      throw new ApiError(
        503,
        "GOOGLE_OAUTH_NOT_CONFIGURED",
        "Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL."
      );
    }
    return new OAuth2Client(this.clientId, this.clientSecret, this.callbackUrl);
  }

  _pruneExpired() {
    const now = Date.now();
    for (const [k, tx] of this.pendingTransactions.entries()) {
      if (tx.expiresAt <= now) this.pendingTransactions.delete(k);
    }
    for (const [k, ex] of this.pendingExchanges.entries()) {
      if (ex.expiresAt <= now) this.pendingExchanges.delete(k);
    }
  }

  createAuthorizationStart({ mode = "login", linkUserId = null } = {}) {
    const client = this._getClient();
    this._pruneExpired();

    const state = base64Url(crypto.randomBytes(24));
    const nonce = base64Url(crypto.randomBytes(24));
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = sha256Base64Url(codeVerifier);
    const expiresAt = Date.now() + TX_TTL_MS;

    this.pendingTransactions.set(state, {
      state,
      nonce,
      codeVerifier,
      mode,
      linkUserId,
      expiresAt,
    });

    const cookieValue = signCookieValue({ state, mode, expiresAt });

    const authUrl = client.generateAuthUrl({
      access_type: "online",
      scope: ["openid", "email", "profile"],
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
      redirect_uri: this.callbackUrl,
    });

    return { authUrl, cookieValue, state };
  }

  async verifyAndConsumeCallback({ code, state, cookieHeader }) {
    this._pruneExpired();

    if (!state || !code) {
      throw new ApiError(400, "INVALID_OAUTH_CALLBACK", "Missing OAuth code or state parameter");
    }

    const cookies = parseCookies(cookieHeader);
    const cookiePayload = verifyCookieValue(cookies[OAUTH_TX_COOKIE]);
    if (!cookiePayload || cookiePayload.state !== state || cookiePayload.expiresAt <= Date.now()) {
      throw new ApiError(403, "INVALID_OAUTH_STATE", "Invalid or missing OAuth state cookie (CSRF check failed)");
    }

    const tx = this.pendingTransactions.get(state);
    this.pendingTransactions.delete(state);
    if (!tx || tx.expiresAt <= Date.now()) {
      throw new ApiError(403, "INVALID_OAUTH_STATE", "OAuth transaction expired or already used");
    }

    const client = this._getClient();
    let tokens;
    try {
      const tokenResponse = await client.getToken({
        code,
        codeVerifier: tx.codeVerifier,
        redirect_uri: this.callbackUrl,
      });
      tokens = tokenResponse.tokens;
    } catch {
      throw new ApiError(401, "GOOGLE_TOKEN_EXCHANGE_FAILED", "Failed to exchange Google authorization code");
    }

    if (!tokens?.id_token) {
      throw new ApiError(401, "GOOGLE_ID_TOKEN_MISSING", "Google did not return an ID token");
    }

    let payload;
    try {
      const expectedAudience = this.clientId || client._clientId || undefined;
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token,
        audience: expectedAudience,
      });
      payload = ticket.getPayload();
    } catch {
      throw new ApiError(401, "INVALID_GOOGLE_CREDENTIAL", "Google ID token verification failed");
    }

    if (!payload) {
      throw new ApiError(401, "INVALID_GOOGLE_CREDENTIAL", "Empty Google ID token payload");
    }
    if (!VALID_ISSUERS.has(payload.iss)) {
      throw new ApiError(401, "INVALID_GOOGLE_CREDENTIAL", "Invalid Google token issuer");
    }
    if (this.clientId && payload.aud !== this.clientId) {
      throw new ApiError(401, "INVALID_GOOGLE_CREDENTIAL", "Invalid Google token audience");
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      throw new ApiError(401, "INVALID_GOOGLE_CREDENTIAL", "Google token has expired");
    }
    if (!payload.nonce || payload.nonce !== tx.nonce) {
      throw new ApiError(401, "INVALID_GOOGLE_NONCE", "Google ID token nonce mismatch");
    }
    if (payload.email_verified !== true || !payload.email || !payload.sub) {
      throw new ApiError(401, "UNVERIFIED_GOOGLE_EMAIL", "Google account email must be verified");
    }

    return {
      mode: tx.mode,
      linkUserId: tx.linkUserId,
      profile: {
        sub: String(payload.sub),
        email: String(payload.email).trim().toLowerCase(),
        name: String(payload.name || payload.email.split("@")[0]).trim(),
        picture: payload.picture ? String(payload.picture) : null,
      },
    };
  }

  async resolveUserFromGoogleProfile({ mode, linkUserId, profile }) {
    if (mode === "link") {
      if (!linkUserId) {
        throw new ApiError(401, "UNAUTHENTICATED", "Authenticated session required to link Google account");
      }
      const user = await User.findById(linkUserId);
      if (!user || !user.isActive || user.pendingRoleReconciliation) {
        throw new ApiError(401, "UNAUTHENTICATED", "User account unavailable for linking");
      }
      if (user.email !== profile.email) {
        throw new ApiError(
          403,
          "GOOGLE_EMAIL_MISMATCH",
          "The Google account email must match your MedRecall account email"
        );
      }
      const existingBySub = await User.findOne({ googleSubject: profile.sub });
      if (existingBySub && existingBySub.id !== user.id) {
        throw new ApiError(409, "GOOGLE_ACCOUNT_IN_USE", "This Google account is already linked to another user");
      }
      if (user.googleSubject && user.googleSubject !== profile.sub) {
        throw new ApiError(409, "ACCOUNT_ALREADY_LINKED", "This account is already linked to a different Google identity");
      }

      user.googleSubject = profile.sub;
      user.emailVerified = true;
      user.authProvider = user.passwordHash ? "LOCAL_AND_GOOGLE" : "GOOGLE";
      if (profile.picture) user.avatarUrl = profile.picture;
      await user.save();

      await recordAudit({
        hospitalId: user.hospitalId,
        actorId: user.id,
        action: "GOOGLE_ACCOUNT_LINKED",
        resourceType: "USER",
        resourceId: user.id,
        outcome: "SUCCESS",
        metadata: { role: user.role },
      });

      return { user, linked: true, isNewPatient: false };
    }

    // Login / Registration flow
    const bySub = await User.findOne({ googleSubject: profile.sub });
    if (bySub) {
      if (!bySub.isActive) {
        await recordAudit({
          hospitalId: bySub.hospitalId,
          actorId: bySub.id,
          action: "AUTH_GOOGLE_LOGIN",
          resourceType: "USER",
          resourceId: bySub.id,
          outcome: "FAILURE",
          metadata: { reason: "INACTIVE_ACCOUNT" },
        });
        throw new ApiError(401, "ACCOUNT_INACTIVE", "This account has been deactivated");
      }
      if (bySub.pendingRoleReconciliation || !bySub.role) {
        throw new ApiError(
          403,
          "ROLE_RECONCILIATION_REQUIRED",
          "Account requires administrative role assignment"
        );
      }

      bySub.emailVerified = true;
      bySub.lastLoginAt = new Date();
      if (profile.picture) bySub.avatarUrl = profile.picture;
      await bySub.save();

      await recordAudit({
        hospitalId: bySub.hospitalId,
        actorId: bySub.id,
        action: "AUTH_GOOGLE_LOGIN",
        resourceType: "USER",
        resourceId: bySub.id,
        outcome: "SUCCESS",
        metadata: { role: bySub.role },
      });

      return { user: bySub, linked: false, isNewPatient: false };
    }

    // Safe email-based account lookup & linking
    const emailMatches = await User.find({ email: profile.email });
    if (emailMatches.length > 1) {
      throw new ApiError(
        409,
        "TENANT_AMBIGUOUS",
        "Multiple hospital accounts share this email; sign in with your password and link Google from your profile."
      );
    }

    if (emailMatches.length === 1) {
      const existing = emailMatches[0];
      if (!existing.isActive) {
        await recordAudit({
          hospitalId: existing.hospitalId,
          actorId: existing.id,
          action: "AUTH_GOOGLE_LOGIN",
          resourceType: "USER",
          resourceId: existing.id,
          outcome: "FAILURE",
          metadata: { reason: "INACTIVE_ACCOUNT" },
        });
        throw new ApiError(401, "ACCOUNT_INACTIVE", "This account has been deactivated");
      }
      if (existing.pendingRoleReconciliation || !existing.role) {
        throw new ApiError(
          403,
          "ROLE_RECONCILIATION_REQUIRED",
          "Account requires administrative role assignment"
        );
      }
      if (existing.googleSubject && existing.googleSubject !== profile.sub) {
        throw new ApiError(
          409,
          "ACCOUNT_LINK_CONFLICT",
          "This account is already linked to a different Google identity"
        );
      }

      existing.googleSubject = profile.sub;
      existing.emailVerified = true;
      existing.authProvider = existing.passwordHash ? "LOCAL_AND_GOOGLE" : "GOOGLE";
      existing.lastLoginAt = new Date();
      if (profile.picture) existing.avatarUrl = profile.picture;
      await existing.save();

      await recordAudit({
        hospitalId: existing.hospitalId,
        actorId: existing.id,
        action: "GOOGLE_ACCOUNT_LINKED",
        resourceType: "USER",
        resourceId: existing.id,
        outcome: "SUCCESS",
        metadata: { preservedRole: existing.role },
      });

      return { user: existing, linked: true, isNewPatient: false };
    }

    // New user registration via Google -> strictly PATIENT role
    const hospital =
      (await Hospital.findOne({ name: "MedRecall Demo General Hospital" })) ||
      (await Hospital.findOne().sort({ createdAt: 1 }));

    if (!hospital) {
      throw new ApiError(503, "TENANT_UNAVAILABLE", "No active hospital tenant is configured");
    }

    const patientUser = await User.create({
      hospitalId: hospital.id,
      name: profile.name,
      email: profile.email,
      passwordHash: null,
      role: "PATIENT",
      authProvider: "GOOGLE",
      googleSubject: profile.sub,
      emailVerified: true,
      patientId: null,
      avatarUrl: profile.picture,
      isActive: true,
      lastLoginAt: new Date(),
    });

    await recordAudit({
      hospitalId: hospital.id,
      actorId: patientUser.id,
      action: "PATIENT_REGISTERED_GOOGLE",
      resourceType: "USER",
      resourceId: patientUser.id,
      outcome: "SUCCESS",
    });

    return { user: patientUser, linked: false, isNewPatient: true };
  }

  createExchangeCode(payload) {
    this._pruneExpired();
    const code = base64Url(crypto.randomBytes(24));
    this.pendingExchanges.set(code, {
      ...payload,
      expiresAt: Date.now() + EXCHANGE_TTL_MS,
    });
    return code;
  }

  consumeExchangeCode(code) {
    this._pruneExpired();
    if (!code) {
      throw new ApiError(400, "INVALID_OAUTH_CODE", "Missing OAuth exchange code");
    }
    const item = this.pendingExchanges.get(code);
    this.pendingExchanges.delete(code);
    if (!item || item.expiresAt <= Date.now()) {
      throw new ApiError(401, "INVALID_OAUTH_CODE", "OAuth exchange code is invalid or expired");
    }
    return item;
  }
}

