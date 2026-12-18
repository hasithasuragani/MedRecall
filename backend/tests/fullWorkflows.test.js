import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { hashPassword } from "../src/middleware/auth.js";
import { AuditLog, Hospital, Medication, Patient, User } from "../src/models/index.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

describe("Comprehensive Workflows: Sessions, Admin Users, Longitudinal Rx/Events, Allergies, Reflect Verifier, Document Download", () => {
  let hospitalA;
  let hospitalB;
  let doctorAToken;
  let doctorARefresh;
  let adminAToken;
  let doctorBToken;

  let reflectOverride = null;

  const fakeHindsight = {
    async checkHealth() {
      return "ok";
    },
    async recallPatient() {
      return {
        memoryStatus: "SUCCESS",
        items: [],
        error: null,
      };
    },
    async reflectPatient() {
      return reflectOverride || { status: "unavailable", summary: "", basedOn: [] };
    },
  };

  const app = createApp({ hindsightGateway: fakeHindsight });

  let originalUploadDir;
  let testUploadDir;

  beforeAll(async () => {
    originalUploadDir = env.uploadDir;
    testUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), "medrecall-wf-tests-"));
    env.uploadDir = testUploadDir;
    await setupTestDatabase();
  });

  afterAll(async () => {
    env.uploadDir = originalUploadDir;
    await fs.rm(testUploadDir, { recursive: true, force: true });
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    reflectOverride = null;
    await clearTestDatabase();
    hospitalA = await Hospital.create({ name: "Alpha Health" });
    hospitalB = await Hospital.create({ name: "Beta Clinic" });
    const passwordHash = await hashPassword("Pass@1234");

    await User.create([
      {
        hospitalId: hospitalA.id,
        name: "Dr. Alpha",
        email: "dr@alpha.demo",
        passwordHash,
        role: "DOCTOR",
      },
      {
        hospitalId: hospitalA.id,
        name: "Admin Alpha",
        email: "admin@alpha.demo",
        passwordHash,
        role: "ADMIN",
      },
      {
        hospitalId: hospitalB.id,
        name: "Dr. Beta",
        email: "dr@beta.demo",
        passwordHash,
        role: "DOCTOR",
      },
    ]);

    const login = async (email) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password: "Pass@1234" });
      return res.body;
    };

    const docA = await login("dr@alpha.demo");
    doctorAToken = docA.accessToken;
    doctorARefresh = docA.refreshToken;
    adminAToken = (await login("admin@alpha.demo")).accessToken;
    doctorBToken = (await login("dr@beta.demo")).accessToken;
  });

  it("revokes refresh tokens on logout and password change, and enforces admin user governance", async () => {
    // Logout revokes refresh token
    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ refreshToken: doctorARefresh });
    expect(logoutRes.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: doctorARefresh });
    expect(refreshAfterLogout.status).toBe(401);

    // Admin creates a pharmacist, changes role, and disables user
    const createRes = await request(app)
      .post("/api/v1/admin/users")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        name: "New Clinician",
        email: "new@alpha.demo",
        password: "NewUser@123",
        role: "PHARMACIST",
      });
    expect(createRes.status).toBe(201);
    const newUserId = createRes.body.id;

    const patchRes = await request(app)
      .patch(`/api/v1/admin/users/${newUserId}`)
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({ role: "DOCTOR", isActive: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.role).toBe("DOCTOR");
    expect(patchRes.body.isActive).toBe(false);

    // Retired SAFETY_REVIEWER role cannot be assigned
    const retiredRes = await request(app)
      .patch(`/api/v1/admin/users/${newUserId}`)
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({ role: "SAFETY_REVIEWER" });
    expect(retiredRes.status).toBe(400);

    const roleAudit = await AuditLog.findOne({ action: "ROLE_CHANGED", resourceId: newUserId });
    expect(roleAudit).toBeTruthy();

    // Change password workflow
    const cpRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ currentPassword: "Pass@1234", newPassword: "UpdatedPass@567" });
    expect(cpRes.status).toBe(200);

    const relogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "dr@alpha.demo", password: "UpdatedPass@567" });
    expect(relogin.status).toBe(200);
  });

  it("tracks versioned prescription dose changes, discontinuation, events, allergies, and patient-reported safety guard", async () => {
    const pRes = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientCode: "P100", displayName: "Longitudinal Patient" });
    const patientId = pRes.body.id;

    const medRes = await request(app)
      .post("/api/v1/medications")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ genericName: "Lisinopril", brandName: "Zestril" });
    const medicationId = medRes.body.id;

    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientId, department: "Cardiology", startedAt: "2026-02-01T09:00:00Z" });
    const encounterId = encRes.body.id;

    // 1. Initiate Rx
    const rxRes = await request(app)
      .post("/api/v1/prescriptions")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        encounterId,
        medicationId,
        doseValue: 10,
        doseUnit: "mg",
        frequency: "QD",
        route: "ORAL",
        startAt: "2026-02-01T09:30:00Z",
      });
    expect(rxRes.status).toBe(201);
    const rxId = rxRes.body.id;

    // 2. Increase dose
    const patchRes = await request(app)
      .patch(`/api/v1/prescriptions/${rxId}`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ doseValue: 20, changeReason: "Blood pressure remained elevated" });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.version).toBe(2);

    // 3. Discontinue Rx
    const discRes = await request(app)
      .post(`/api/v1/prescriptions/${rxId}/discontinue`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ reason: "Persistent dry cough" });
    expect(discRes.status).toBe(200);
    expect(discRes.body.status).toBe("DISCONTINUED");
    expect(discRes.body.version).toBe(3);

    const histRes = await request(app)
      .get(`/api/v1/prescriptions/${rxId}/history`)
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.items.length).toBe(3);
    expect(histRes.body.items.map((h) => h.changeType)).toEqual([
      "INITIATED",
      "DOSE_CHANGED",
      "DISCONTINUED",
    ]);

    // Patient-reported incident trying to send CONFIRMED causality is downgraded to SUSPECTED
    const incRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        patientId,
        encounterId,
        medicationId,
        incidentType: "ADVERSE_REACTION",
        description: "Patient reported persistent dry cough",
        causalityStatus: "CONFIRMED",
        reportedSource: "PATIENT_REPORTED",
      });
    expect(incRes.status).toBe(201);
    expect(incRes.body.incident.causalityStatus).toBe("SUSPECTED");
    expect(incRes.body.incident.reportedSource).toBe("PATIENT_REPORTED");

    // Structured allergy recorded -> surfaced during medication review
    const allergyRes = await request(app)
      .post(`/api/v1/patients/${patientId}/allergies`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        medicationId,
        substanceName: "Zestril",
        reactionDescription: "Persistent cough intolerance",
        severity: "MILD",
        verificationStatus: "VERIFIED",
      });
    expect(allergyRes.status).toBe(201);
    expect(allergyRes.body.normalizedIngredient).toBe("lisinopril");

    // Check longitudinal events endpoint
    const eventsRes = await request(app)
      .get(`/api/v1/patients/${patientId}/events`)
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(eventsRes.status).toBe(200);
    const eventTypes = eventsRes.body.items.map((e) => e.eventType);
    expect(eventTypes).toContain("MEDICATION_INITIATED");
    expect(eventTypes).toContain("DOSAGE_INCREASED");
    expect(eventTypes).toContain("MEDICATION_DISCONTINUED");
    expect(eventTypes).toContain("INCIDENT_REPORTED");
    expect(eventTypes).toContain("ALLERGY_RECORDED");

    // Medication review surfaces allergy & unverified candidate
    const revRes = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientId, medicationId });
    expect(revRes.status).toBe(201);
    expect(revRes.body.allergies.length).toBe(1);

    // Filter incidents endpoint
    const listInc = await request(app)
      .get(`/api/v1/incidents?patientId=${patientId}&verificationStatus=PENDING_REVIEW`)
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(listInc.status).toBe(200);
    expect(listInc.body.items.length).toBe(1);
  });

  it("omits unsupported Hindsight Reflect claims and enforces tenant isolation on document download", async () => {
    const p = await Patient.create({
      hospitalId: hospitalA.id,
      patientCode: "P200",
      displayName: "Reflect Test Patient",
    });
    const med = await Medication.create({
      normalizedIngredient: "amoxicillin",
      genericName: "Amoxicillin",
    });
    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientId: p.id, startedAt: "2026-03-01T09:00:00Z" });
    const incRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        patientId: p.id,
        encounterId: encRes.body.id,
        medicationId: med.id,
        incidentType: "ADVERSE_REACTION",
        description: "Suspected hives",
        causalityStatus: "SUSPECTED",
      });
    await request(app)
      .post(`/api/v1/incidents/${incRes.body.incidentId}/verify`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ decision: "VERIFIED" });

    // Inject Reflect response citing an unverified/bogus incident ID -> must omit & mark PARTIAL
    reflectOverride = {
      status: "ok",
      summary: "Confirmed severe anaphylaxis on unknown date.",
      basedOn: ["00000000-0000-0000-0000-000000000777"],
    };

    const reviewRes = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientId: p.id, medicationId: med.id });
    expect(reviewRes.status).toBe(201);
    expect(reviewRes.body.retrievalStatus).toBe("PARTIAL");
    expect(reviewRes.body.summary).not.toContain("anaphylaxis");

    // Upload document & test authenticated download + cross-tenant denial
    const uploadRes = await request(app)
      .post("/api/v1/documents")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .field("patientId", p.id)
      .attach("file", Buffer.from("Amoxicillin rash note", "utf8"), "note.txt");
    expect(uploadRes.status).toBe(201);
    const docId = uploadRes.body.document.id;

    const dlOk = await request(app)
      .get(`/api/v1/documents/${docId}/file`)
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(dlOk.status).toBe(200);
    expect(dlOk.text).toBe("Amoxicillin rash note");

    const dlCrossTenant = await request(app)
      .get(`/api/v1/documents/${docId}/file`)
      .set("Authorization", `Bearer ${doctorBToken}`);
    expect(dlCrossTenant.status).toBe(403);
  });
});
