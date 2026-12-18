import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { hashPassword } from "../src/middleware/auth.js";
import {
  Document,
  Hospital,
  Medication,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  Patient,
} from "../src/models/index.js";
import { GoogleOAuthService } from "../src/services/googleOAuthService.js";
import { migrateUsersAndRoles } from "../src/services/migrationService.js";
import { seedSyntheticDemoData } from "../src/services/seedService.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

function makeStubOAuthClient(nextPayloadFn) {
  return {
    _clientId: "test-google-client-id",
    generateAuthUrl({ state, nonce }) {
      return `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}&nonce=${encodeURIComponent(nonce)}`;
    },
    async getToken({ code }) {
      if (code === "bad-code") throw new Error("invalid_grant");
      return { tokens: { id_token: `id_tok_${code}` } };
    },
    async verifyIdToken({ idToken }) {
      const payload = nextPayloadFn(idToken);
      return {
        getPayload: () => payload,
      };
    },
  };
}

describe("Google OAuth, Patient Portal, RBAC, and Bug Fix Verification", () => {
  let originalUploadDir;
  let testUploadDir;
  let nextClaims = null;
  let lastNonce = null;

  const stubClient = makeStubOAuthClient(() => nextClaims);
  const googleService = new GoogleOAuthService({
    clientId: "test-google-client-id",
    clientSecret: "test-google-secret",
    callbackUrl: "http://localhost:8000/api/v1/auth/google/callback",
    oauthClient: stubClient,
  });

  const retainedCalls = [];
  const fakeHindsight = {
    async checkHealth() {
      return "ok";
    },
    async retainPatientExperience(tenantId, patientId, payload) {
      retainedCalls.push({ tenantId, patientId, payload });
      return { bankId: `${tenantId}:${patientId}`, documentRef: payload.documentId };
    },
    async retainInstitutionalSignal() {
      return { bankId: "inst", documentRef: "inst_1" };
    },
    async recallPatient() {
      return { memoryStatus: "EMPTY", items: [], error: null };
    },
  };

  const app = createApp({ hindsightGateway: fakeHindsight, googleOAuthService: googleService });

  let doctorToken;
  let pharmacistToken;
  let adminToken;
  let patientToken;
  let p1;
  let p2;

  beforeAll(async () => {
    originalUploadDir = env.uploadDir;
    testUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "medrecall-portal-tests-"));
    env.uploadDir = testUploadDir;
    await setupTestDatabase();
  });

  afterAll(async () => {
    env.uploadDir = originalUploadDir;
    await fs.rm(testUploadDir, { recursive: true, force: true });
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    retainedCalls.length = 0;
    nextClaims = null;
    lastNonce = null;
    await clearTestDatabase();
    await seedSyntheticDemoData();

    const login = async (email) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password: "Pass@1234" });
      return res.body.accessToken;
    };

    doctorToken = await login("doctor@medrecall.demo");
    pharmacistToken = await login("pharmacist@medrecall.demo");
    adminToken = await login("admin@medrecall.demo");
    patientToken = await login("patient@medrecall.demo");
    p1 = await Patient.findOne({ patientCode: "P001" });
    p2 = await Patient.findOne({ patientCode: "P002" });
  });

  async function startGoogleFlow() {
    const startRes = await request(app).get("/api/v1/auth/google/start");
    expect(startRes.status).toBe(302);
    const redirectUrl = new URL(startRes.headers.location);
    const state = redirectUrl.searchParams.get("state");
    lastNonce = redirectUrl.searchParams.get("nonce");
    const cookies = startRes.headers["set-cookie"];
    return { state, nonce: lastNonce, cookies };
  }

  it("reports unconfigured Google OAuth safely when credentials are absent", async () => {
    const unconfiguredApp = createApp({
      googleOAuthService: new GoogleOAuthService({
        clientId: "",
        clientSecret: "",
        callbackUrl: "",
      }),
    });

    const statusRes = await request(unconfiguredApp).get("/api/v1/auth/google/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(false);

    const startJsonRes = await request(unconfiguredApp).get("/api/v1/auth/google/start?format=json");
    expect(startJsonRes.status).toBe(503);
    expect(startJsonRes.body.error.code).toBe("GOOGLE_OAUTH_NOT_CONFIGURED");
  });

  it("validates CSRF state/cookie and rejects invalid, expired, or unverified Google credentials", async () => {
    const { state, nonce, cookies } = await startGoogleFlow();

    // Missing CSRF cookie -> 403
    const csrfRes = await request(app).get(
      `/api/v1/auth/google/callback?code=good&state=${encodeURIComponent(state)}&format=json`
    );
    expect(csrfRes.status).toBe(403);

    // Unverified email -> 401
    const flow2 = await startGoogleFlow();
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: flow2.nonce,
      sub: "google-sub-unverified",
      email: "unverified@example.com",
      email_verified: false,
    };
    const unverifiedRes = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok&state=${encodeURIComponent(flow2.state)}&format=json`)
      .set("Cookie", flow2.cookies);
    expect(unverifiedRes.status).toBe(401);

    // Expired token -> 401
    const flow3 = await startGoogleFlow();
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) - 10,
      nonce: flow3.nonce,
      sub: "google-sub-expired",
      email: "expired@example.com",
      email_verified: true,
    };
    const expiredRes = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok&state=${encodeURIComponent(flow3.state)}&format=json`)
      .set("Cookie", flow3.cookies);
    expect(expiredRes.status).toBe(401);

    // Replay of consumed state from step 1 fails
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce,
      sub: "google-sub-replay",
      email: "replay@example.com",
      email_verified: true,
    };
    // Consume once successfully
    const okRes = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok&state=${encodeURIComponent(state)}`)
      .set("Cookie", cookies);
    expect(okRes.status).toBe(302);
    // Second replay rejected
    const replayRes = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok&state=${encodeURIComponent(state)}&format=json`)
      .set("Cookie", cookies);
    expect(replayRes.status).toBe(403);
  });

  it("registers new Google users strictly as PATIENT and safely links existing DOCTOR preserving role", async () => {
    // 1. New user via Google -> PATIENT with patientId = null
    const flow1 = await startGoogleFlow();
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: flow1.nonce,
      sub: "google-sub-new-patient",
      email: "new.patient@gmail.com",
      name: "New Google Patient",
      email_verified: true,
    };
    const cb1 = await request(app)
      .get(`/api/v1/auth/google/callback?code=c1&state=${encodeURIComponent(flow1.state)}`)
      .set("Cookie", flow1.cookies);
    expect(cb1.status).toBe(302);
    const exCode1 = new URL(cb1.headers.location).searchParams.get("oauth_code");
    expect(exCode1).toBeTruthy();

    const exRes1 = await request(app)
      .post("/api/v1/auth/google/exchange")
      .send({ code: exCode1 });
    expect(exRes1.status).toBe(200);
    expect(exRes1.body.user.role).toBe("PATIENT");
    expect(exRes1.body.user.patientId).toBeNull();
    expect(exRes1.body.isNewPatient).toBe(true);
    expect(exRes1.body.accessToken).toBeTruthy();
    expect(exRes1.body.refreshToken).toBeTruthy();

    // Exchange code is single-use
    const reuseRes = await request(app)
      .post("/api/v1/auth/google/exchange")
      .send({ code: exCode1 });
    expect(reuseRes.status).toBe(401);

    // 2. Existing Doctor signs in with matching verified Google email -> links safely, preserves DOCTOR role
    const flow2 = await startGoogleFlow();
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: flow2.nonce,
      sub: "google-sub-doctor",
      email: "doctor@medrecall.demo",
      name: "Dr. Asha Rao",
      email_verified: true,
    };
    const cb2 = await request(app)
      .get(`/api/v1/auth/google/callback?code=c2&state=${encodeURIComponent(flow2.state)}`)
      .set("Cookie", flow2.cookies);
    const exCode2 = new URL(cb2.headers.location).searchParams.get("oauth_code");
    const exRes2 = await request(app)
      .post("/api/v1/auth/google/exchange")
      .send({ code: exCode2 });
    expect(exRes2.status).toBe(200);
    expect(exRes2.body.user.role).toBe("DOCTOR");
    expect(exRes2.body.user.hasGoogleLinked).toBe(true);
  });

  it("enforces patient portal ownership, read-only boundaries, experience safety, and token linking", async () => {
    // Seeded patient@medrecall.demo can access own portal endpoints
    const dashRes = await request(app)
      .get("/api/v1/patient/dashboard")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.patient.patientCode).toBe("P001");
    expect(dashRes.body.totalPrescriptionsCount).toBe(1);
    expect(dashRes.body.allergiesCount).toBe(1);

    const profileRes = await request(app)
      .get("/api/v1/patient/profile")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.patient.id).toBe(p1.id);

    const rxRes = await request(app)
      .get("/api/v1/patient/prescriptions")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(rxRes.status).toBe(200);
    expect(rxRes.body.items.length).toBe(1);

    // Patient CANNOT access clinician/admin routes (403)
    const p2Timeline = await request(app)
      .get(`/api/v1/patients/${p2.id}/timeline`)
      .set("Authorization", `Bearer ${patientToken}`);
    expect(p2Timeline.status).toBe(403);

    const adminUsers = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(adminUsers.status).toBe(403);

    const patterns = await request(app)
      .get("/api/v1/analytics/patterns")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patterns.status).toBe(403);

    const createRx = await request(app)
      .post("/api/v1/prescriptions")
      .set("Authorization", `Bearer ${patientToken}`)
      .send({});
    expect(createRx.status).toBe(403);

    // Upload document for P002 as doctor, verify P001 patient cannot download it via /patient/documents/:id/file
    const p2DocUpload = await request(app)
      .post("/api/v1/documents")
      .set("Authorization", `Bearer ${doctorToken}`)
      .field("patientId", p2.id)
      .attach("file", Buffer.from("P002 private note", "utf8"), "p2_note.txt");
    expect(p2DocUpload.status).toBe(201);

    const crossDownload = await request(app)
      .get(`/api/v1/patient/documents/${p2DocUpload.body.document.id}/file`)
      .set("Authorization", `Bearer ${patientToken}`);
    expect(crossDownload.status).toBe(403);

    // Patient submits medication experience -> forced PATIENT_REPORTED + PENDING_REVIEW + UNASSESSED, NOT synced to Hindsight
    const expRes = await request(app)
      .post("/api/v1/patient/experiences")
      .set("Authorization", `Bearer ${patientToken}`)
      .field("medicationName", "Azithromycin")
      .field("incidentType", "ADVERSE_REACTION")
      .field("severity", "MILD")
      .field("description", "Mild nausea after second dose")
      .field("verificationStatus", "VERIFIED")
      .field("causalityStatus", "CONFIRMED");
    expect(expRes.status).toBe(201);
    expect(expRes.body.incident.reportedSource).toBe("PATIENT_REPORTED");
    expect(expRes.body.incident.verificationStatus).toBe("PENDING_REVIEW");
    expect(expRes.body.incident.causalityStatus).toBe("UNASSESSED");
    expect(expRes.body.memorySyncStatus).toBe("NOT_ELIGIBLE");

    // Patient cannot verify their own incident
    const selfVerify = await request(app)
      .post(`/api/v1/incidents/${expRes.body.incident.id}/verify`)
      .set("Authorization", `Bearer ${patientToken}`)
      .send({ decision: "VERIFIED" });
    expect(selfVerify.status).toBe(403);

    // Admin issues single-use link token for unlinked P002 -> new Google patient links via token
    const tokenRes = await request(app)
      .post(`/api/v1/admin/patients/${p2.id}/link-token`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ allowedEmail: "p2user@gmail.com", expiresInHours: 24 });
    expect(tokenRes.status).toBe(201);
    expect(tokenRes.body.token).toBeTruthy();

    // Register p2user via Google
    const flowP2 = await startGoogleFlow();
    nextClaims = {
      iss: "https://accounts.google.com",
      aud: "test-google-client-id",
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce: flowP2.nonce,
      sub: "google-sub-p2",
      email: "p2user@gmail.com",
      name: "P2 Portal User",
      email_verified: true,
    };
    const cbP2 = await request(app)
      .get(`/api/v1/auth/google/callback?code=cp2&state=${encodeURIComponent(flowP2.state)}`)
      .set("Cookie", flowP2.cookies);
    const exCodeP2 = new URL(cbP2.headers.location).searchParams.get("oauth_code");
    const exResP2 = await request(app).post("/api/v1/auth/google/exchange").send({ code: exCodeP2 });
    const p2UserToken = exResP2.body.accessToken;

    // Cannot access dashboard before linking
    const unlinkedDash = await request(app)
      .get("/api/v1/patient/dashboard")
      .set("Authorization", `Bearer ${p2UserToken}`);
    expect(unlinkedDash.status).toBe(403);
    expect(unlinkedDash.body.error.code).toBe("PATIENT_LINK_REQUIRED");

    // Redeem link token
    const redeemRes = await request(app)
      .post("/api/v1/patient/link-record")
      .set("Authorization", `Bearer ${p2UserToken}`)
      .send({ token: tokenRes.body.token });
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body.patientId).toBe(p2.id);

    // P2 user can now access own P002 data, and cannot download P001 docs
    const p2Dash = await request(app)
      .get("/api/v1/patient/dashboard")
      .set("Authorization", `Bearer ${p2UserToken}`);
    expect(p2Dash.status).toBe(200);
    expect(p2Dash.body.patient.patientCode).toBe("P002");

    // Check Document count belongs to P001 vs P002
    const p1OwnDoc = await Document.create({
      hospitalId: p1.hospitalId,
      patientId: p1.id,
      uploadedBy: p1.id,
      storageKey: "test-key.txt",
      fileName: "p1.txt",
      mimeType: "text/plain",
      sizeBytes: 10,
      checksum: "abc",
    });
    const p2DownloadP1 = await request(app)
      .get(`/api/v1/patient/documents/${p1OwnDoc.id}/file`)
      .set("Authorization", `Bearer ${p2UserToken}`);
    expect(p2DownloadP1.status).toBe(403);
  });

  it("supports AlertCard PENDING reopen, excludes soft-deleted records, scopes outbox by tenant, and safely migrates SAFETY_REVIEWER", async () => {
    // 1. Reopen medication review disposition to PENDING
    const amox = await Medication.findOne({ normalizedIngredient: "amoxicillin" });
    const revRes = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientId: p1.id, medicationId: amox.id });
    expect(revRes.status).toBe(201);

    const ackRes = await request(app)
      .patch(`/api/v1/medication-reviews/${revRes.body.reviewId}/disposition`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ disposition: "ACKNOWLEDGED" });
    expect(ackRes.status).toBe(200);
    expect(ackRes.body.disposition).toBe("ACKNOWLEDGED");

    const reopenRes = await request(app)
      .patch(`/api/v1/medication-reviews/${revRes.body.reviewId}/disposition`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ disposition: "PENDING" });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.disposition).toBe("PENDING");

    // 2. Soft-deleted patient excluded from dashboard metrics
    const beforeDash = await request(app)
      .get("/api/v1/analytics/dashboard")
      .set("Authorization", `Bearer ${doctorToken}`);
    const p3 = await Patient.findOne({ patientCode: "P003" });
    const delRes = await request(app)
      .delete(`/api/v1/patients/${p3.id}`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(delRes.status).toBe(200);

    const afterDash = await request(app)
      .get("/api/v1/analytics/dashboard")
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(afterDash.body.patientCount).toBe(beforeDash.body.patientCount - 1);

    // 3. Tenant-scoped memory-sync run does not process another hospital's outbox job
    const otherHospital = await Hospital.create({ name: "Other Hospital" });
    const otherPat = await Patient.create({
      hospitalId: otherHospital.id,
      patientCode: "OTH-1",
      displayName: "Other Patient",
    });
    const otherBank = await MemoryBank.create({
      hospitalId: otherHospital.id,
      scope: "PATIENT",
      patientId: otherPat.id,
      hindsightBankRef: "other_bank",
    });
    const otherInc = await MedicationIncident.create({
      hospitalId: otherHospital.id,
      patientId: otherPat.id,
      encounterId: "00000000-0000-4000-8000-000000000001",
      incidentType: "ADVERSE_REACTION",
      description: "Other hospital verified event",
      severity: "MILD",
      causalityStatus: "SUSPECTED",
      verificationStatus: "VERIFIED",
    });
    const otherJob = await MemorySync.create({
      hospitalId: otherHospital.id,
      incidentId: otherInc.id,
      bankId: otherBank.id,
      eventType: "RETAIN_EXPERIENCE",
      idempotencyKey: `${otherInc.id}:v1:RETAIN_EXPERIENCE`,
      status: "PENDING",
    });

    await request(app)
      .post("/api/v1/admin/memory-sync/run")
      .set("Authorization", `Bearer ${adminToken}`);

    const reloadedOtherJob = await MemorySync.findById(otherJob.id);
    expect(reloadedOtherJob.status).toBe("PENDING");

    // 4. Legacy SAFETY_REVIEWER account migration does not silently promote role and requires admin reconciliation
    const legacyId = "00000000-0000-4000-8000-000000000999";
    await mongoose.connection.collection("users").insertOne({
      _id: legacyId,
      hospitalId: p1.hospitalId,
      name: "Legacy Safety Reviewer",
      email: "legacy.safety@medrecall.demo",
      passwordHash: await hashPassword("Pass@1234"),
      role: "SAFETY_REVIEWER",
      isActive: true,
      createdAt: new Date(),
    });

    const migRes = await migrateUsersAndRoles();
    expect(migRes.flaggedLegacyUsers).toBe(1);

    const legacyLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "legacy.safety@medrecall.demo", password: "Pass@1234" });
    expect(legacyLogin.status).toBe(401);

    // Admin explicitly reconciles role & reactivates
    const reconcileRes = await request(app)
      .patch(`/api/v1/admin/users/${legacyId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "PHARMACIST", isActive: true });
    expect(reconcileRes.status).toBe(200);
    expect(reconcileRes.body.role).toBe("PHARMACIST");
    expect(reconcileRes.body.pendingRoleReconciliation).toBe(false);

    // 5. Pharmacist has distinct dashboard & cannot create prescriptions or access admin endpoints
    const pharmDash = await request(app)
      .get("/api/v1/analytics/dashboard")
      .set("Authorization", `Bearer ${pharmacistToken}`);
    expect(pharmDash.status).toBe(200);
    expect(pharmDash.body.role).toBe("PHARMACIST");
    expect(pharmDash.body).toHaveProperty("pendingPrescriptionsCount");
    expect(pharmDash.body).toHaveProperty("dosageUpdatesCount");

    const pharmAdmin = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${pharmacistToken}`);
    expect(pharmAdmin.status).toBe(403);

    // Admin cannot access clinical patient timeline
    const adminTimeline = await request(app)
      .get(`/api/v1/patients/${p1.id}/timeline`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminTimeline.status).toBe(403);
  });
});
