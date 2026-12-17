import crypto from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { hashToken } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";

const VALID_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

export function isGoogleIdTokenConfigured() {
  return Boolean(env.googleClientId);
}

export function isGoogleOAuthCodeConfigured() {
  return Boolean(env.googleClientId && env.googleClientSecret);
}

function createOAuthClient() {
  if (!env.googleClientId) {
    throw new ApiError(
      503,
      "GOOGLE_AUTH_NOT_CONFIGURED",
      "Google authentication is not configured on this server (missing GOOGLE_CLIENT_ID)."
    );
  }
  return new OAuth2Client(
    env.googleClientId,
    env.googleClientSecret || undefined,
    env.googleRedirectUri
  );
}

export async function verifyGoogleIdToken(idToken, { oauthClient = null } = {}) {
  if (!idToken || typeof idToken !== "string") {
    throw new ApiError(400, "INVALID_GOOGLE_TOKEN", "Google ID token is required");
  }
  const client = oauthClient || createOAuthClient();
  if (!env.googleClientId) {
    throw new ApiError(
      503,
      "GOOGLE_AUTH_NOT_CONFIGURED",
      "Google authentication is not configured on this server (missing GOOGLE_CLIENT_ID)."
    );
  }

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: env.googleClientId,
    });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google ID token verification failed");
  }

  if (!payload) {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google token payload missing");
  }
  if (payload.aud !== env.googleClientId) {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google token audience mismatch");
  }
  if (!VALID_ISSUERS.has(payload.iss)) {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google token issuer invalid");
  }
  if (!payload.exp || payload.exp * 1000 <= Date.now()) {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google token has expired");
  }
  if (payload.email_verified !== true || !payload.email || !payload.sub) {
    throw new ApiError(
      401,
      "GOOGLE_EMAIL_UNVERIFIED",
      "Google account must provide a verified email address"
    );
  }

  return {
    sub: String(payload.sub),
    email: String(payload.email).trim().toLowerCase(),
    name: String(payload.name || payload.email.split("@")[0]).trim(),
    picture: payload.picture ? String(payload.picture) : null,
    emailVerified: true,
  };
}

export function createOAuthStateAndUrl({
  mode = "login",
  hospitalId = null,
  linkToken = null,
  oauthClient = null,
} = {}) {
  if (!isGoogleOAuthCodeConfigured()) {
    throw new ApiError(
      503,
      "GOOGLE_AUTH_NOT_CONFIGURED",
      "Google OAuth client credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured."
    );
  }

  const client = oauthClient || createOAuthClient();
  const nonce = crypto.randomUUID();
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");

  const state = jwt.sign(
    {
      type: "google_oauth_state",
      nonce,
      codeVerifier,
      mode,
      hospitalId: hospitalId || null,
      linkToken: linkToken || null,
    },
    env.jwtAccessSecret,
    { expiresIn: "10m" }
  );

  const authUrl = client.generateAuthUrl({
    access_type: "online",
    scope: ["openid", "email", "profile"],
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });

  return {
    authUrl,
    state,
    csrfCookieValue: hashToken(nonce),
  };
}

export async function exchangeGoogleAuthCode({
  code,
  state,
  csrfCookie,
  oauthClient = null,
}) {
  if (!isGoogleOAuthCodeConfigured()) {
    throw new ApiError(
      503,
      "GOOGLE_AUTH_NOT_CONFIGURED",
      "Google OAuth is not configured on this server."
    );
  }
  if (!code || !state) {
    throw new ApiError(400, "INVALID_OAUTH_CALLBACK", "Missing Google OAuth code or state");
  }

  let statePayload;
  try {
    statePayload = jwt.verify(state, env.jwtAccessSecret);
    if (statePayload.type !== "google_oauth_state") {
      throw new Error("Invalid state type");
    }
  } catch {
    throw new ApiError(401, "INVALID_OAUTH_STATE", "OAuth state token is invalid or expired");
  }

  if (!csrfCookie || csrfCookie !== hashToken(statePayload.nonce)) {
    throw new ApiError(403, "OAUTH_CSRF_MISMATCH", "OAuth CSRF validation failed");
  }

  const client = oauthClient || createOAuthClient();
  let tokens;
  try {
    const tokenResp = await client.getToken({
      code,
      codeVerifier: statePayload.codeVerifier,
      redirect_uri: env.googleRedirectUri,
    });
    tokens = tokenResp.tokens;
  } catch {
    throw new ApiError(401, "GOOGLE_CODE_EXCHANGE_FAILED", "Failed to exchange Google OAuth code");
  }

  if (!tokens?.id_token) {
    throw new ApiError(401, "INVALID_GOOGLE_TOKEN", "Google OAuth response did not include an ID token");
  }

  const googleUser = await verifyGoogleIdToken(tokens.id_token, { oauthClient: client });
  return { googleUser, statePayload };
}

export function signGoogleLinkTicket({ userId, googleSubject, email }) {
  return jwt.sign(
    {
      type: "google_link_ticket",
      userId,
      googleSubject,
      email,
    },
    env.jwtAccessSecret,
    { expiresIn: "10m" }
  );
}

export function verifyGoogleLinkTicket(ticket) {
  try {
    const payload = jwt.verify(ticket, env.jwtAccessSecret);
    if (payload.type !== "google_link_ticket") {
      throw new Error("Invalid ticket");
    }
    return payload;
  } catch {
    throw new ApiError(401, "INVALID_LINK_TICKET", "Google account linking session expired");
  }
}

export function signGoogleHandoffToken(data) {
  return jwt.sign(
    {
      type: "google_handoff",
      jti: crypto.randomUUID(),
      ...data,
    },
    env.jwtAccessSecret,
    { expiresIn: "2m" }
  );
}

export function verifyGoogleHandoffToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtAccessSecret);
    if (payload.type !== "google_handoff") {
      throw new Error("Invalid handoff token");
    }
    return payload;
  } catch {
    throw new ApiError(401, "INVALID_OAUTH_HANDOFF", "Google sign-in handoff expired or invalid");
  }
}

