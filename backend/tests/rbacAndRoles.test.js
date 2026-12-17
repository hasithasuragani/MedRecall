import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/middleware/auth.js";
import {
  Hospital,
  Medication,
  MedicationIncident,
  MemoryBank,
  MemorySync,
  Patient,
  User,
} from "../src/models/index.js";
import { runRoleAndAuthMigration } from "../src/scripts/migrateUsersAndRoles.js";
import { seedSyntheticDemoData } from "../src/services/seedService.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

describe("Role-Based Dashboards, Permission Matrix, Multi-Tenant Outbox, and Legacy Role Migration", () => {
  const retainedByTenant = [];
  const fakeHindsight = {
    async checkHealth() {
      return "ok";
    },
    async retainPatientExperience(tenantId, patientId, payload) {
      retainedByTenant.push({ tenantId, patientId, documentId: payload.documentId });
      return { bankId: tenantId, documentRef: payload.documentId };
    },
    async retainInstitutionalSignal(tenantId, payload) {
      return { bankId: tenantId, documentRef: payload.documentId };
    },
  };

  const app = createApp({ hindsightGateway: fakeHindsight });

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    retainedByTenant.length = 0;
    await clearTestDatabase();
    await seedSyntheticDemoData();
  });

  async function login(email) {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email, password: "Pass@1234" });
    return res.body;
  }

  it("returns distinct role-specific dashboards and enforces strict 4-role API matrix", async () => {
    const doctor = await login("doctor@medrecall.demo");
    const pharmacist = await login("pharmacist@medrecall.demo");
    const patient = await login("patient@medrecall.demo");
    const admin = await login("admin@medrecall.demo");

    // 1. Distinct dashboards
    const [docDash, pharmDash, adminDash, ptDash] = await Promise.all([
      request(app).get("/api/v1/analytics/dashboard").set("Authorization", `Bearer ${doctor.accessToken}`),
      request(app).get("/api/v1/analytics/dashboard").set("Authorization", `Bearer ${pharmacist.accessToken}`),
      request(app).get("/api/v1/analytics/dashboard").set("Authorization", `Bearer ${admin.accessToken}`),
      request(app).get("/api/v1/patient-portal/dashboard").set("Authorization", `Bearer ${patient.accessToken}`),
    ]);

    expect(docDash.status).toBe(200);
    expect(docDash.body.role).toBe("DOCTOR");
    expect(docDash.body).toHaveProperty("activeEncountersCount");
    expect(docDash.body).toHaveProperty("prescriptionsIssuedCount");

    expect(pharmDash.status).toBe(200);
    expect(pharmDash.body.role).toBe("PHARMACIST");
    expect(pharmDash.body).toHaveProperty("prescriptionsAwaitingReviewCount");
    expect(pharmDash.body).toHaveProperty("dosageModificationsCount");

    expect(adminDash.status).toBe(200);
    expect(adminDash.body.role).toBe("ADMIN");
    expect(adminDash.body).toHaveProperty("totalUsers");
    expect(adminDash.body.recentIncidents).toEqual([]); // No clinical PHI in admin dashboard

    expect(ptDash.status).toBe(200);
    expect(ptDash.body.patient.patientCode).toBe("P001");
    expect(ptDash.body.counts.activeMedications).toBe(1);

    // 2. Role restrictions
    const p1 = await Patient.findOne({ patientCode: "P001" });
    const pendingInc = await MedicationIncident.findOne({ verificationStatus: "PENDING_REVIEW" });

    // Pharmacist cannot create Rx, confirm causality, or access admin
    const pharmCreateRx = await request(app)
      .post("/api/v1/prescriptions")
      .set("Authorization", `Bearer ${pharmacist.accessToken}`)
      .send({});
    expect(pharmCreateRx.status).toBe(403);

    const pharmConfirm = await request(app)
      .post(`/api/v1/incidents/${pendingInc.id}/verify`)
      .set("Authorization", `Bearer ${pharmacist.accessToken}`)
      .send({
        decision: "CORRECTED",
        correctionJson: { causalityStatus: "CONFIRMED" },
      });
    expect(pharmConfirm.status).toBe(403);

    const pharmAdmin = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${pharmacist.accessToken}`);
    expect(pharmAdmin.status).toBe(403);

    // Doctor cannot access admin endpoints
    const docAdmin = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${doctor.accessToken}`);
    expect(docAdmin.status).toBe(403);

    // Admin cannot access clinical patient endpoints or patient portal
    const adminPatients = await request(app)
      .get(`/api/v1/patients/${p1.id}/timeline`)
      .set("Authorization", `Bearer ${admin.accessToken}`);
    expect(adminPatients.status).toBe(403);

    // Patient cannot access clinician or admin endpoints
    const ptClinician = await request(app)
      .get("/api/v1/patients")
      .set("Authorization", `Bearer ${patient.accessToken}`);
    expect(ptClinician.status).toBe(403);

    const ptAdmin = await request(app)
      .get("/api/v1/admin/users")
      .set("Authorization", `Bearer ${patient.accessToken}`);
    expect(ptAdmin.status).toBe(403);
  });

  it("restricts admin outbox sync run to the admin's hospital and excludes soft-deleted counts", async () => {
    const adminA = await login("admin@medrecall.demo");
    const hospitalA = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
    const doctorA = await User.findOne({ hospitalId: hospitalA.id, role: "DOCTOR" });

    // Create Hospital B with its own pending outbox job
    const hospitalB = await Hospital.create({ name: "Beta General Hospital" });
    const passwordHash = await hashPassword("Pass@1234");
    const doctorB = await User.create({
      hospitalId: hospitalB.id,
      name: "Dr. Beta",
      email: "drb@beta.demo",
      passwordHash,
      authProvider: "LOCAL",
      emailVerified: true,
      role: "DOCTOR",
    });
    const patB = await Patient.create({
      hospitalId: hospitalB.id,
      patientCode: "PB01",
      displayName: "Beta Patient",
    });
    const med = await Medication.findOne({ normalizedIngredient: "amoxicillin" });
    const bankB = await MemoryBank.create({
      hospitalId: hospitalB.id,
      scope: "PATIENT",
      patientId: patB.id,
      hindsightBankRef: `medrecall_t_${hospitalB.id}_p_${patB.id}`,
    });
    const incB = await MedicationIncident.create({
      hospitalId: hospitalB.id,
      patientId: patB.id,
      encounterId: "00000000-0000-0000-0000-000000000123",
      medicationId: med.id,
      incidentType: "ADVERSE_REACTION",
      description: "Hospital B incident",
      verificationStatus: "VERIFIED",
      verifiedBy: doctorB.id,
    });
    await MemorySync.create({
      hospitalId: hospitalB.id,
      incidentId: incB.id,
      bankId: bankB.id,
      eventType: "RETAIN_EXPERIENCE",
      idempotencyKey: `${incB.id}:v1:RETAIN_EXPERIENCE`,
      status: "PENDING",
    });

    // Admin A runs outbox sync -> must NOT process Hospital B's job
    const syncRun = await request(app)
      .post("/api/v1/admin/memory-sync/run")
      .set("Authorization", `Bearer ${adminA.accessToken}`);
    expect(syncRun.status).toBe(200);
    expect(retainedByTenant.every((r) => r.tenantId === hospitalA.id)).toBe(true);

    const jobB = await MemorySync.findOne({ hospitalId: hospitalB.id });
    expect(jobB.status).toBe("PENDING");

    // Soft-deleted patient & incident excluded from dashboard counts
    const docAToken = (await login("doctor@medrecall.demo")).accessToken;
    const patA = await Patient.findOne({ hospitalId: hospitalA.id, patientCode: "P004" });
    await request(app)
      .delete(`/api/v1/patients/${patA.id}`)
      .set("Authorization", `Bearer ${docAToken}`);
    await MedicationIncident.updateOne(
      { hospitalId: hospitalA.id, patientId: patA.id },
      { $set: { deletedAt: new Date() } }
    );

    const dashAfterDelete = await request(app)
      .get("/api/v1/analytics/dashboard")
      .set("Authorization", `Bearer ${docAToken}`);
    expect(dashAfterDelete.body.patientCount).toBe(3);
    expect(dashAfterDelete.body.verifiedIncidentsCount).toBe(3);
    void doctorA;
  });

  it("safely disables legacy SAFETY_REVIEWER users on migration until explicitly reconciled by Admin", async () => {
    const hospital = await Hospital.findOne({ name: "MedRecall Demo General Hospital" });
    const passwordHash = await hashPassword("Pass@1234");
    const legacyId = "11111111-1111-4111-8111-111111111111";

    await User.collection.insertOne({
      _id: legacyId,
      hospitalId: hospital.id,
      name: "Legacy Safety Officer",
      email: "legacy.safety@medrecall.demo",
      passwordHash,
      role: "SAFETY_REVIEWER",
      isActive: true,
      createdAt: new Date(),
    });

    const migRes = await runRoleAndAuthMigration();
    expect(migRes.migratedLegacyReviewers).toBe(1);

    // Cannot log in before reconciliation
    const blockedLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "legacy.safety@medrecall.demo", password: "Pass@1234" });
    expect(blockedLogin.status).toBe(401); // Disabled & pendingRoleReconciliation

    // Admin explicitly reconciles role to PHARMACIST
    const admin = await login("admin@medrecall.demo");
    const recRes = await request(app)
      .post(`/api/v1/admin/users/${legacyId}/reconcile`)
      .set("Authorization", `Bearer ${admin.accessToken}`)
      .send({ role: "PHARMACIST", isActive: true });
    expect(recRes.status).toBe(200);
    expect(recRes.body.role).toBe("PHARMACIST");
    expect(recRes.body.pendingRoleReconciliation).toBe(false);

    const postReconcileLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "legacy.safety@medrecall.demo", password: "Pass@1234" });
    expect(postReconcileLogin.status).toBe(200);
    expect(postReconcileLogin.body.user.role).toBe("PHARMACIST");
  });
});

