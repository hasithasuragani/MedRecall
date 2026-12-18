import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env, validateProductionEnv } from "../src/config/env.js";
import { hashPassword } from "../src/middleware/auth.js";
import {
  Encounter,
  Hospital,
  Medication,
  MedicationIncident,
  MemorySync,
  Patient,
  RefreshToken,
  User,
} from "../src/models/index.js";
import { processPendingOutbox, recoverStaleProcessingJobs } from "../src/workers/memorySyncWorker.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

function createReconcilingHindsightMock() {
  const docs = new Map();
  return {
    docs,
    async checkHealth() {
      return "ok";
    },
    async retainPatientExperience(tenantId, patientId, payload) {
      const bankKey = `${tenantId}:${patientId}`;
      const bankDocs = docs.get(bankKey) || new Map();
      bankDocs.set(payload.documentId, payload);
      docs.set(bankKey, bankDocs);
      return { bankId: bankKey, documentRef: payload.documentId };
    },
    async reconcilePatientMemory(tenantId, patientId, { documentId, content, metadata, supersededDocumentIds = [] }) {
      const bankKey = `${tenantId}:${patientId}`;
      const bankDocs = docs.get(bankKey) || new Map();
      for (const oldId of supersededDocumentIds) {
        bankDocs.delete(oldId);
      }
      bankDocs.set(documentId, { documentId, content, metadata });
      docs.set(bankKey, bankDocs);
      return { bankId: bankKey, documentRef: documentId };
    },
    async retainInstitutionalSignal(_tenantId, payload) {
      return { bankId: "inst", documentRef: payload.documentId };
    },
    async recallPatient() {
      return { memoryStatus: "EMPTY", items: [], error: null };
    },
  };
}

describe("Phase 1 Regression & Security Fixes", () => {
  let hindsightMock;
  let app;
  let hospital;
  let doctorToken;
  let adminToken;
  let medAmox;
  let originalUploadDir;
  let testUploadDir;

  beforeAll(async () => {
    originalUploadDir = env.uploadDir;
    testUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "medrecall-phase1-"));
    env.uploadDir = testUploadDir;
    await setupTestDatabase();
  });

  afterAll(async () => {
    env.uploadDir = originalUploadDir;
    await fs.rm(testUploadDir, { recursive: true, force: true });
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    hindsightMock = createReconcilingHindsightMock();
    app = createApp({ hindsightGateway: hindsightMock });

    hospital = await Hospital.create({ name: "Phase 1 General" });
    const passwordHash = await hashPassword("Pass@1234");
    await User.create([
      {
        hospitalId: hospital.id,
        name: "Dr. One",
        email: "doc1@phase1.demo",
        passwordHash,
        role: "DOCTOR",
        isActive: true,
      },
      {
        hospitalId: hospital.id,
        name: "Admin One",
        email: "admin1@phase1.demo",
        passwordHash,
        role: "ADMIN",
        isActive: true,
      },
    ]);
    medAmox = await Medication.create({
      normalizedIngredient: "amoxicillin",
      genericName: "Amoxicillin",
      brandName: "Amoxil",
      strength: "500 mg",
      dosageForm: "Capsule",
      route: "ORAL",
    });

    const login = async (email) => {
      const res = await request(app).post("/api/v1/auth/login").send({ email, password: "Pass@1234" });
      return res.body.accessToken;
    };
    doctorToken = await login("doc1@phase1.demo");
    adminToken = await login("admin1@phase1.demo");
  });

  it("allows newly onboarded patient without encounters to report an experience while keeping clinicianId required for clinical encounters", async () => {
    const passwordHash = await hashPassword("Pass@1234");
    const patUser = await User.create({
      hospitalId: hospital.id,
      name: "New Patient",
      email: "newpatient@phase1.demo",
      passwordHash,
      role: "PATIENT",
      patientId: null,
      isActive: true,
    });
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "newpatient@phase1.demo", password: "Pass@1234" });
    const patToken = loginRes.body.accessToken;

    const onboardRes = await request(app)
      .post("/api/v1/patient/onboarding")
      .set("Authorization", `Bearer ${patToken}`)
      .send({ displayName: "New Patient", gender: "Female" });
    expect(onboardRes.status).toBe(201);

    const expRes = await request(app)
      .post("/api/v1/patient/experiences")
      .set("Authorization", `Bearer ${patToken}`)
      .send({
        medicationName: "Amoxicillin",
        incidentType: "ADVERSE_REACTION",
        description: "Mild itching shortly after capsule",
        severity: "MILD",
      });
    expect(expRes.status).toBe(201);
    expect(expRes.body.incident.reportedSource).toBe("PATIENT_REPORTED");
    expect(expRes.body.incident.verificationStatus).toBe("PENDING_REVIEW");

    const enc = await Encounter.findById(expRes.body.incident.encounterId);
    expect(enc.encounterOrigin).toBe("PATIENT_SELF_REPORT");
    expect(enc.clinicianId).toBeNull();

    // Clinician encounters still enforce clinicianId required
    await expect(
      Encounter.create({
        hospitalId: hospital.id,
        patientId: patUser.id,
        encounterOrigin: "CLINICIAN",
        clinicianId: null,
        startedAt: new Date(),
      })
    ).rejects.toThrow();
  });

  it("enforces validateProductionEnv against default JWT secrets and missing MONGODB_URI", () => {
    expect(() =>
      validateProductionEnv({
        nodeEnv: "production",
        mongodbUri: "mongodb://localhost:27017/medrecall",
        jwtAccessSecret: "dev-insecure-access-secret-change-before-deploy-32",
        jwtRefreshSecret: "a-very-strong-refresh-secret-with-at-least-32-characters",
      })
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      validateProductionEnv({
        nodeEnv: "production",
        mongodbUri: "",
        jwtAccessSecret: "a-very-strong-access-secret-with-at-least-32-characters",
        jwtRefreshSecret: "a-very-strong-refresh-secret-with-at-least-32-characters",
      })
    ).toThrow(/MONGODB_URI/);

    expect(() =>
      validateProductionEnv({
        nodeEnv: "production",
        mongodbUri: "mongodb://localhost:27017/medrecall",
        jwtAccessSecret: "a-very-strong-access-secret-with-at-least-32-characters",
        jwtRefreshSecret: "a-very-strong-refresh-secret-with-at-least-32-characters",
      })
    ).not.toThrow();
  });

  it("reconciles Hindsight after post-verification interventions/outcomes, supersedes stale versions, and recovers stale PROCESSING jobs", async () => {
    const pRes = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientCode: "PX1", displayName: "Patient X" });
    const eRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientId: pRes.body.id, department: "Clinic", startedAt: "2026-10-01T10:00:00Z" });
    const iRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: pRes.body.id,
        encounterId: eRes.body.id,
        medicationId: medAmox.id,
        incidentType: "ADVERSE_REACTION",
        description: "Skin rash",
        severity: "MODERATE",
        causalityStatus: "SUSPECTED",
      });
    expect(iRes.status).toBe(201);
    const incId = iRes.body.incidentId;

    await request(app)
      .post(`/api/v1/incidents/${incId}/verify`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ decision: "VERIFIED", notes: "Verified initial rash" });

    await processPendingOutbox({ hindsightGateway: hindsightMock, hospitalId: hospital.id });
    const bankDocsBefore = hindsightMock.docs.get(`${hospital.id}:${pRes.body.id}`);
    expect(bankDocsBefore.has(`${incId}_v1`)).toBe(true);

    // Add intervention + outcome AFTER verification
    const ivRes = await request(app)
      .post(`/api/v1/incidents/${incId}/interventions`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        interventionType: "DISCONTINUED",
        description: "Stopped Amoxicillin",
        performedAt: "2026-10-01T12:00:00Z",
      });
    expect(ivRes.status).toBe(201);

    const outRes = await request(app)
      .post(`/api/v1/incidents/${incId}/outcomes`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        outcomeStatus: "RESOLVED",
        description: "Rash cleared",
        observedAt: "2026-10-05T10:00:00Z",
      });
    expect(outRes.status).toBe(201);

    await processPendingOutbox({ hindsightGateway: hindsightMock, hospitalId: hospital.id });
    const bankDocsAfter = hindsightMock.docs.get(`${hospital.id}:${pRes.body.id}`);
    expect(bankDocsAfter.has(`${incId}_v1`)).toBe(false);
    expect(bankDocsAfter.has(`${incId}_v2`)).toBe(false);
    expect(bankDocsAfter.has(`${incId}_v3`)).toBe(true);
    expect(bankDocsAfter.get(`${incId}_v3`).content).toContain("Rash cleared");

    // Stale PROCESSING job recovery + admin retry attempts reset
    const syncJob = await MemorySync.findOne({ incidentId: incId, eventType: "RECONCILE_EXPERIENCE" });
    syncJob.status = "PROCESSING";
    syncJob.attempts = 2;
    syncJob.processingStartedAt = new Date(Date.now() - 10 * 60 * 1000);
    await syncJob.save();

    const recovered = await recoverStaleProcessingJobs({ hospitalId: hospital.id });
    expect(recovered).toBeGreaterThanOrEqual(1);
    const reloaded = await MemorySync.findById(syncJob.id);
    expect(reloaded.status).toBe("RETRY");

    reloaded.status = "FAILED";
    reloaded.attempts = 5;
    await reloaded.save();
    const retryRes = await request(app)
      .post(`/api/v1/admin/memory-sync/${syncJob.id}/retry`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.attempts).toBe(0);
    expect(retryRes.body.status).toBe("RETRY");
  });

  it("allows patientCode reuse after archiving, rejects invalid date queries cleanly, and rotates/revokes refresh tokens on role change or expired-access logout", async () => {
    const p1 = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientCode: "REUSE1", displayName: "Archived First" });
    expect(p1.status).toBe(201);

    const delRes = await request(app)
      .delete(`/api/v1/patients/${p1.body.id}`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(delRes.status).toBe(200);

    const p2 = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientCode: "REUSE1", displayName: "Recreated Active" });
    expect(p2.status).toBe(201);

    const badDateRes = await request(app)
      .get("/api/v1/incidents?from=not-a-date")
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(badDateRes.status).toBe(400);

    // Refresh token rotation + expired access logout + role-change revocation
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "doc1@phase1.demo", password: "Pass@1234" });
    const oldRefresh = loginRes.body.refreshToken;

    const rotRes = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: oldRefresh });
    expect(rotRes.status).toBe(200);
    expect(rotRes.body.refreshToken).toBeTruthy();
    expect(rotRes.body.refreshToken).not.toBe(oldRefresh);

    // Replaying old rotated refresh token is rejected
    const replayRes = await request(app).post("/api/v1/auth/refresh").send({ refreshToken: oldRefresh });
    expect(replayRes.status).toBe(401);

    // Logout using expired access token + valid rotated refresh token succeeds
    const expiredAccess = jwt.sign(
      { sub: loginRes.body.user.id, hospitalId: hospital.id, role: "DOCTOR", type: "access" },
      env.jwtAccessSecret,
      { expiresIn: -10 }
    );
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${expiredAccess}`)
      .send({ refreshToken: rotRes.body.refreshToken });
    expect(logoutRes.status).toBe(200);

    // Role change revokes active refresh tokens
    const staffRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Staff", email: "staff@phase1.demo", password: "Pass@1234", role: "PHARMACIST" });
    const staffLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "staff@phase1.demo", password: "Pass@1234" });
    await request(app)
      .patch(`/api/v1/admin/users/${staffRes.body.id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ role: "DOCTOR" });
    const activeTokens = await RefreshToken.countDocuments({ userId: staffRes.body.id, revokedAt: null });
    expect(activeTokens).toBe(0);
    const postRoleRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: staffLogin.body.refreshToken });
    expect(postRoleRefresh.status).toBe(401);

    // Unused import check safeguard
    expect(await MedicationIncident.countDocuments({ hospitalId: hospital.id })).toBe(0);
    expect(await Patient.countDocuments({ hospitalId: hospital.id, deletedAt: null })).toBe(1);
    expect(await Patient.countDocuments({ hospitalId: hospital.id })).toBe(2);
  });
});
