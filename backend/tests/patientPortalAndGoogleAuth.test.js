import fs from "node:fs/promises";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import {
  Hospital,
  MedicationIncident,
  MemorySync,
  Patient,
  User,
} from "../src/models/index.js";
import { seedSyntheticDemoData } from "../src/services/seedService.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

function createMockGoogleClient() {
  const tokenPayloads = new Map();
  return {
    tokenPayloads,
    async verifyIdToken({ idToken, audience }) {
      const payload = tokenPayloads.get(idToken);
      if (!payload) {
        throw new Error("Invalid token");
      }
      if (payload.aud && payload.aud !== audience) {
        throw new Error("Audience mismatch");
      }
      return {
        getPayload: () => payload,
      };
    },
    generateAuthUrl({ state }) {
      return `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`;
    },
    async getToken({ code }) {
      return { tokens: { id_token: code } };
    },
  };
}

describe("Patient Portal, Secure 1-to-1 Patient Linking, IDOR Prevention, and Google OAuth", () => {
  const mockGoogleClient = createMockGoogleClient();
  const app = createApp({
    hindsightGateway: { checkHealth: async () => "unavailable" },
    googleOAuthClient: mockGoogleClient,
  });

  const prevClientId = env.googleClientId;
  const prevClientSecret = env.googleClientSecret;

  beforeAll(async () => {
    env.googleClientId = "test-google-client-id.apps.googleusercontent.com";
    env.googleClientSecret = "test-google-client-secret";
    await setupTestDatabase();
  });

  afterAll(async () => {
    env.googleClientId = prevClientId;
    env.googleClientSecret = prevClientSecret;
    await fs.rm(env.uploadDir, { recursive: true, force: true });
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    mockGoogleClient.tokenPayloads.clear();
    await clearTestDatabase();
    await seedSyntheticDemoData();
  });

  async function login(email) {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password: "Pass@1234" });
    return res.body;
  }

  it("enforces PATIENT-only public registration, one-time linking tokens, and prevents duplicate patient claims", async () => {
    const hospital = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
    const admin = await login("admin@medrecall.demo");
    const p2 = await Patient.findOne({ patientCode: "P002" });

    // Reject public registration attempting elevated role
    const badRoleReg = await request(app).post("/api/v1/auth/register").send({
      name: "Attacker",
      email: "attacker@example.com",
      password: "Password@123",
      role: "DOCTOR",
      hospitalId: hospital.id,
    });
    expect(badRoleReg.status).toBe(403);

    // Register patient without token -> unlinked, portal clinical routes blocked with PATIENT_NOT_LINKED
    const regRes = await request(app).post("/api/v1/auth/register").send({
      name: "P002 Portal User",
      email: "p2user@example.com",
      password: "Password@123",
      hospitalId: hospital.id,
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.role).toBe("PATIENT");
    expect(regRes.body.user.patientId).toBeNull();

    const blockedPortal = await request(app)
      .get("/api/v1/patient-portal/dashboard")
      .set("Authorization", `Bearer ${regRes.body.accessToken}`);
    expect(blockedPortal.status).toBe(403);
    expect(blockedPortal.body.error.code).toBe("PATIENT_NOT_LINKED");

    // Cannot claim a patient just by passing patientCode without an admin-issued link token
    const bogusLink = await request(app)
      .post("/api/v1/patient-portal/link")
      .set("Authorization", `Bearer ${regRes.body.accessToken}`)
      .send({ linkToken: "P002" });
    expect(bogusLink.status).toBe(400);

    // Admin issues one-time link token for P002
    const tokRes = await request(app)
      .post(`/api/v1/admin/patients/${p2.id}/link-token`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ expiresInHours: 24 });
    expect(tokRes.status).toBe(201);
    const rawToken = tokRes.body.linkToken;

    // Patient redeems token -> linked 1-to-1
    const linkRes = await request(app)
      .post("/api/v1/patient-portal/link")
      .set("Authorization", `Bearer ${regRes.body.accessToken}`)
      .send({ linkToken: rawToken, dateOfBirth: "1978-09-23" });
    expect(linkRes.status).toBe(200);
    expect(linkRes.body.user.patientId).toBe(p2.id);

    // Second patient account cannot reuse token or claim P002
    const secondReg = await request(app).post("/api/v1/auth/register").send({
      name: "Second Claimant",
      email: "second@example.com",
      password: "Password@123",
      hospitalId: hospital.id,
    });
    const reuseRes = await request(app)
      .post("/api/v1/patient-portal/link")
      .set("Authorization", `Bearer ${secondReg.body.accessToken}`)
      .send({ linkToken: rawToken });
    expect(reuseRes.status).toBe(400);

    // Admin cannot issue another link token for already-linked P002
    const secondTok = await request(app)
      .post(`/api/v1/admin/patients/${p2.id}/link-token`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({});
    expect(secondTok.status).toBe(409);
  });

  it("supports complete patient portal workflows, keeps patient submissions unverified, and prevents IDOR", async () => {
    const p1Auth = await login("patient@medrecall.demo");
    const p1Token = p1Auth.accessToken;

    // Profile read & contact-only update (cannot overwrite clinical fields)
    const profRes = await request(app)
      .get("/api/v1/patient-portal/profile")
      .set("Authorization", `Bearer ${p1Token}`);
    expect(profRes.status).toBe(200);
    expect(profRes.body.patient.patientCode).toBe("P001");
    expect(profRes.body.allergies.length).toBe(1);

    const patchProf = await request(app)
      .patch("/api/v1/patient-portal/profile")
      .set("Authorization", `Bearer ${p1Token}`)
      .send({ contactPhone: "+1-555-0999", patientCode: "HACKED" });
    expect(patchProf.status).toBe(200);
    expect(patchProf.body.patient.contactPhone).toBe("+1-555-0999");
    expect(patchProf.body.patient.patientCode).toBe("P001"); // Unchanged

    // Medications, allergies, and timeline
    const medsRes = await request(app)
      .get("/api/v1/patient-portal/medications")
      .set("Authorization", `Bearer ${p1Token}`);
    expect(medsRes.status).toBe(200);
    expect(medsRes.body.active.length).toBe(1);
    expect(medsRes.body.discontinued.length).toBe(1);

    const timelineRes = await request(app)
      .get("/api/v1/patient-portal/timeline")
      .set("Authorization", `Bearer ${p1Token}`);
    expect(timelineRes.status).toBe(200);
    expect(timelineRes.body.timeline.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(timelineRes.body)).not.toContain("medrecall_t_");

    // Patient reports a medication experience -> must remain PATIENT_REPORTED & PENDING_REVIEW, NO MemorySync
    const beforeSyncs = await MemorySync.countDocuments({});
    const expRes = await request(app)
      .post("/api/v1/patient-portal/experiences")
      .set("Authorization", `Bearer ${p1Token}`)
      .field("medicationName", "Azithromycin")
      .field("description", "Mild nausea after morning dose")
      .field("severity", "MILD")
      .attach("file", Buffer.from("Azithromycin mild nausea note", "utf8"), "patient_note.txt");
    expect(expRes.status).toBe(201);
    expect(expRes.body.incident.reportedSource).toBe("PATIENT_REPORTED");
    expect(expRes.body.incident.verificationStatus).toBe("PENDING_REVIEW");
    expect(expRes.body.incident.causalityStatus).toBe("SUSPECTED");
    expect(await MemorySync.countDocuments({})).toBe(beforeSyncs);

    // Patient uploads document -> PENDING_REVIEW, no incident/memory sync created
    const docUp = await request(app)
      .post("/api/v1/patient-portal/documents")
      .set("Authorization", `Bearer ${p1Token}`)
      .attach("file", Buffer.from("Lab summary note", "utf8"), "lab.txt");
    expect(docUp.status).toBe(201);
    expect(docUp.body.document.verificationStatus).toBe("PENDING_REVIEW");

    // Link P002 to another patient account and test IDOR prevention on P001's document
    const hospital = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
    const admin = await login("admin@medrecall.demo");
    const p2 = await Patient.findOne({ patientCode: "P002" });
    const tokRes = await request(app)
      .post(`/api/v1/admin/patients/${p2.id}/link-token`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({});
    const p2Reg = await request(app).post("/api/v1/auth/register").send({
      name: "P002 User",
      email: "p2idor@example.com",
      password: "Password@123",
      hospitalId: hospital.id,
      linkToken: tokRes.body.linkToken,
    });
    expect(p2Reg.status).toBe(201);

    const idorDownload = await request(app)
      .get(`/api/v1/patient-portal/documents/${docUp.body.document.id}/file`)
      .set("Authorization", `Bearer ${p2Reg.body.accessToken}`);
    expect(idorDownload.status).toBe(403);

    // Patient cannot verify their own incident or prescribe
    const selfVerify = await request(app)
      .post(`/api/v1/incidents/${expRes.body.incident.id}/verify`)
      .set("Authorization", `Bearer ${p1Token}`)
      .send({ decision: "VERIFIED" });
    expect(selfVerify.status).toBe(403);
    void MedicationIncident;
  });

  it("authenticates via Google OAuth safely, rejects invalid tokens, enforces ownership verification on linking, and preserves roles", async () => {
    const hospital = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
    const futureExp = Math.floor(Date.now() / 1000) + 3600;

    // 1. Invalid Google token rejected
    const badGoogle = await request(app).post("/api/v1/auth/google").send({
      idToken: "bogus-token",
    });
    expect(badGoogle.status).toBe(401);

    // 2. Unverified Google email rejected
    mockGoogleClient.tokenPayloads.set("unverified-tok", {
      sub: "g-sub-unv",
      email: "unv@example.com",
      email_verified: false,
      aud: env.googleClientId,
      iss: "https://accounts.google.com",
      exp: futureExp,
    });
    const unvRes = await request(app).post("/api/v1/auth/google").send({
      idToken: "unverified-tok",
    });
    expect(unvRes.status).toBe(401);

    // 3. New Google user -> creates PATIENT only (never DOCTOR/ADMIN)
    mockGoogleClient.tokenPayloads.set("new-patient-tok", {
      sub: "g-sub-new-patient",
      email: "new.google.patient@example.com",
      name: "Google Patient",
      email_verified: true,
      aud: env.googleClientId,
      iss: "https://accounts.google.com",
      exp: futureExp,
    });
    const newGoogleRes = await request(app).post("/api/v1/auth/google").send({
      idToken: "new-patient-tok",
      hospitalId: hospital.id,
    });
    expect(newGoogleRes.status).toBe(200);
    expect(newGoogleRes.body.user.role).toBe("PATIENT");
    expect(newGoogleRes.body.user.googleLinked).toBe(true);
    expect(newGoogleRes.body.accessToken).toBeTruthy();

    // 4. Existing LOCAL doctor matching Google email -> requires password ownership verification
    mockGoogleClient.tokenPayloads.set("existing-doc-tok", {
      sub: "g-sub-doc",
      email: "doctor@medrecall.demo",
      name: "Dr. Asha Rao",
      email_verified: true,
      aud: env.googleClientId,
      iss: "https://accounts.google.com",
      exp: futureExp,
    });
    const linkChallenge = await request(app).post("/api/v1/auth/google").send({
      idToken: "existing-doc-tok",
    });
    expect(linkChallenge.status).toBe(200);
    expect(linkChallenge.body.requiresOwnershipVerification).toBe(true);
    expect(linkChallenge.body.linkTicket).toBeTruthy();
    // Duplicate account NOT created
    expect(await User.countDocuments({ email: "doctor@medrecall.demo" })).toBe(1);

    // Wrong password rejected
    const wrongPw = await request(app).post("/api/v1/auth/google/confirm-link").send({
      linkTicket: linkChallenge.body.linkTicket,
      password: "WrongPassword",
    });
    expect(wrongPw.status).toBe(401);

    // Correct password links Google and logs in as DOCTOR
    const confirmed = await request(app).post("/api/v1/auth/google/confirm-link").send({
      linkTicket: linkChallenge.body.linkTicket,
      password: "Pass@1234",
    });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.user.role).toBe("DOCTOR");
    expect(confirmed.body.user.googleLinked).toBe(true);

    // Subsequent Google login succeeds directly and preserves DOCTOR role
    const directDocGoogle = await request(app).post("/api/v1/auth/google").send({
      idToken: "existing-doc-tok",
    });
    expect(directDocGoogle.status).toBe(200);
    expect(directDocGoogle.body.user.role).toBe("DOCTOR");

    // 5. OAuth state & CSRF cookie protection on callback
    const startRes = await request(app).post("/api/v1/auth/google/start").send({ mode: "login" });
    expect(startRes.status).toBe(200);
    expect(startRes.body.authUrl).toContain("accounts.google.com");

    const badCsrfCb = await request(app).get(
      `/api/v1/auth/google/callback?code=existing-doc-tok&state=${encodeURIComponent(startRes.body.state)}`
    );
    expect(badCsrfCb.status).toBe(302);
    expect(badCsrfCb.headers.location).toContain("error=");
  });
});

