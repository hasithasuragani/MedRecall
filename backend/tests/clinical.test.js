import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/middleware/auth.js";
import { AuditLog, Hospital, MemorySync, User } from "../src/models/index.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

describe("Module 2: Clinical Core, Normalization, Verification, and Timeline", () => {
  const app = createApp({
    hindsightGateway: { checkHealth: async () => "unavailable" },
  });

  let hospitalA;
  let hospitalB;
  let doctorAToken;
  let doctorBToken;
  let adminAToken;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    hospitalA = await Hospital.create({ name: "City General A" });
    hospitalB = await Hospital.create({ name: "Metro Care B" });
    const passwordHash = await hashPassword("DemoPass@123");

    await User.create([
      {
        hospitalId: hospitalA.id,
        name: "Dr. A",
        email: "dra@hospitala.demo",
        passwordHash,
        role: "DOCTOR",
      },
      {
        hospitalId: hospitalB.id,
        name: "Dr. B",
        email: "drb@hospitalb.demo",
        passwordHash,
        role: "DOCTOR",
      },
      {
        hospitalId: hospitalA.id,
        name: "Admin A",
        email: "admin@hospitala.demo",
        passwordHash,
        role: "ADMIN",
      },
    ]);

    const login = async (email) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password: "DemoPass@123" });
      return res.body.accessToken;
    };

    doctorAToken = await login("dra@hospitala.demo");
    doctorBToken = await login("drb@hospitalb.demo");
    adminAToken = await login("admin@hospitala.demo");
  });

  it("creates full clinical timeline, verifies incident, and queues outbox sync", async () => {
    const patientRes = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientCode: "P001", displayName: "Synthetic Patient P001" });
    expect(patientRes.status).toBe(201);
    const patientId = patientRes.body.id;

    const medRes = await request(app)
      .post("/api/v1/medications")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        genericName: "Amoxicillin",
        brandName: "Amoxil",
        strength: "500 mg",
        dosageForm: "Capsule",
        route: "ORAL",
      });
    expect(medRes.status).toBe(201);
    expect(medRes.body.normalizedIngredient).toBe("amoxicillin");

    // Brand search resolves via normalized ingredient
    const medSearch = await request(app)
      .get("/api/v1/medications?q=Amoxil")
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(medSearch.status).toBe(200);
    expect(medSearch.body.items.length).toBe(1);

    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        patientId,
        department: "Outpatient Medicine",
        startedAt: "2026-01-18T09:00:00Z",
      });
    expect(encRes.status).toBe(201);
    const encounterId = encRes.body.id;

    const rxRes = await request(app)
      .post("/api/v1/prescriptions")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        encounterId,
        medicationId: medRes.body.id,
        doseValue: 500,
        doseUnit: "mg",
        frequency: "TID",
        route: "ORAL",
        startAt: "2026-01-18T09:30:00Z",
      });
    expect(rxRes.status).toBe(201);

    const incRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        patientId,
        encounterId,
        prescriptionId: rxRes.body.id,
        medicationId: medRes.body.id,
        incidentType: "ADVERSE_REACTION",
        description: "Maculopapular rash documented 24h after initiation",
        severity: "MODERATE",
        causalityStatus: "SUSPECTED",
        occurredAt: "2026-01-19T10:00:00Z",
      });
    expect(incRes.status).toBe(201);
    expect(incRes.body.memorySyncStatus).toBe("NOT_ELIGIBLE");
    const incidentId = incRes.body.incidentId;

    const ivRes = await request(app)
      .post(`/api/v1/incidents/${incidentId}/interventions`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        interventionType: "DISCONTINUED",
        description: "Medication discontinued and supportive antihistamine provided",
        performedAt: "2026-01-19T11:00:00Z",
      });
    expect(ivRes.status).toBe(201);

    // Append two follow-up outcomes (append-only)
    const out1 = await request(app)
      .post(`/api/v1/incidents/${incidentId}/outcomes`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        outcomeStatus: "IMPROVED",
        description: "Rash fading after 48 hours",
        observedAt: "2026-01-21T10:00:00Z",
      });
    expect(out1.status).toBe(201);

    const out2 = await request(app)
      .post(`/api/v1/incidents/${incidentId}/outcomes`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        outcomeStatus: "RESOLVED",
        description: "Skin completely clear at day 5 follow-up",
        observedAt: "2026-01-24T10:00:00Z",
      });
    expect(out2.status).toBe(201);

    // Verify incident -> queues MemorySync PENDING
    const verifyRes = await request(app)
      .post(`/api/v1/incidents/${incidentId}/verify`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ decision: "VERIFIED", notes: "Confirmed against clinical chart" });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.memorySyncStatus).toBe("PENDING");

    // Correction increments version and queues reconciliation
    const correctRes = await request(app)
      .post(`/api/v1/incidents/${incidentId}/verify`)
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        decision: "CORRECTED",
        notes: "Updated causality to PROBABLE",
        correctionJson: { causalityStatus: "PROBABLE" },
      });
    expect(correctRes.status).toBe(200);
    expect(correctRes.body.incident.version).toBe(2);
    expect(correctRes.body.memorySyncStatus).toBe("RECONCILIATION_REQUIRED");

    const syncJobs = await MemorySync.find({ incidentId });
    expect(syncJobs.length).toBe(2);

    const timelineRes = await request(app)
      .get(`/api/v1/patients/${patientId}/timeline`)
      .set("Authorization", `Bearer ${doctorAToken}`);
    expect(timelineRes.status).toBe(200);
    expect(timelineRes.body.encounters.length).toBe(1);
    expect(timelineRes.body.prescriptions.length).toBe(1);
    expect(timelineRes.body.incidents.length).toBe(1);
    expect(timelineRes.body.incidents[0].interventions.length).toBe(1);
    expect(timelineRes.body.incidents[0].outcomes.length).toBe(2);
    expect(timelineRes.body.incidents[0].causalityStatus).toBe("PROBABLE");
  });

  it("enforces tenant isolation, admin least privilege, and patient-encounter consistency", async () => {
    const p1Res = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientCode: "P001", displayName: "Tenant A Patient" });
    const p2Res = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientCode: "P002", displayName: "Tenant A Second Patient" });

    // Cross-tenant read denied
    const crossTenantRes = await request(app)
      .get(`/api/v1/patients/${p1Res.body.id}/timeline`)
      .set("Authorization", `Bearer ${doctorBToken}`);
    expect(crossTenantRes.status).toBe(403);

    const crossAudit = await AuditLog.findOne({ action: "CROSS_TENANT_ACCESS_DENIED" });
    expect(crossAudit).toBeTruthy();

    // Admin has no default clinical patient access
    const adminRes = await request(app)
      .get("/api/v1/patients")
      .set("Authorization", `Bearer ${adminAToken}`);
    expect(adminRes.status).toBe(403);

    // Encounter belongs to p1, incident tries to attach p2 -> rejected
    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({ patientId: p1Res.body.id, startedAt: "2026-01-18T09:00:00Z" });

    const mismatchRes = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorAToken}`)
      .send({
        patientId: p2Res.body.id,
        encounterId: encRes.body.id,
        incidentType: "ADVERSE_REACTION",
        description: "Mismatched patient encounter test",
      });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.error.code).toBe("PATIENT_ENCOUNTER_MISMATCH");
  });
});
