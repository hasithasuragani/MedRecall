import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/middleware/auth.js";
import { Hospital, MemorySync, User } from "../src/models/index.js";
import { processPendingOutbox } from "../src/workers/memorySyncWorker.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

function createFakeHindsight({ unavailable = false, extraUnresolvableItem = null } = {}) {
  const patientBanks = new Map();
  const tenantBanks = new Map();

  return {
    patientBanks,
    tenantBanks,
    unavailable,
    async checkHealth() {
      return this.unavailable ? "unavailable" : "ok";
    },
    async retainPatientExperience(tenantId, patientId, payload) {
      if (this.unavailable) {
        throw new Error("Hindsight unreachable");
      }
      const key = `${tenantId}:${patientId}`;
      const list = patientBanks.get(key) || [];
      list.push(payload);
      patientBanks.set(key, list);
      return { bankId: key, documentRef: payload.documentId };
    },
    async reconcilePatientMemory(tenantId, patientId, payload) {
      return this.retainPatientExperience(tenantId, patientId, payload);
    },
    async retainInstitutionalSignal(tenantId, payload) {
      if (this.unavailable) {
        throw new Error("Hindsight unreachable");
      }
      const list = tenantBanks.get(tenantId) || [];
      list.push(payload);
      tenantBanks.set(tenantId, list);
      return { bankId: tenantId, documentRef: payload.documentId };
    },
    async recallPatient(tenantId, patientId, { activeIngredient }) {
      if (this.unavailable) {
        return { memoryStatus: "UNAVAILABLE", items: [], error: "Connection refused" };
      }
      const key = `${tenantId}:${patientId}`;
      const items = (patientBanks.get(key) || [])
        .filter((doc) =>
          doc.content.toLowerCase().includes(String(activeIngredient || "").toLowerCase())
        )
        .map((doc) => ({
          text: doc.content,
          metadata: doc.metadata,
          documentId: doc.documentId,
        }));

      if (extraUnresolvableItem) {
        items.push(extraUnresolvableItem);
      }

      return {
        memoryStatus: items.length > 0 ? "SUCCESS" : "EMPTY",
        items,
        error: null,
      };
    },
  };
}

describe("Module 3: Hindsight Memory, Outbox Sync, and Medication Review Recall", () => {
  let fakeHindsight;
  let app;
  let hospital;
  let doctorToken;
  let adminToken;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    fakeHindsight = createFakeHindsight();
    app = createApp({ hindsightGateway: fakeHindsight });

    hospital = await Hospital.create({ name: "St. Jude Demo" });
    const passwordHash = await hashPassword("Pass@1234");
    await User.create([
      {
        hospitalId: hospital.id,
        name: "Dr. Rao",
        email: "rao@stjude.demo",
        passwordHash,
        role: "DOCTOR",
      },
      {
        hospitalId: hospital.id,
        name: "Admin User",
        email: "admin@stjude.demo",
        passwordHash,
        role: "ADMIN",
      },
    ]);

    const login = async (email) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password: "Pass@1234" });
      return res.body.accessToken;
    };

    doctorToken = await login("rao@stjude.demo");
    adminToken = await login("admin@stjude.demo");
  });

  async function seedPatientIncident(patientCode, displayName) {
    const p = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientCode, displayName });
    const med = await request(app)
      .post("/api/v1/medications")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ genericName: "Amoxicillin", brandName: "Amoxil" });
    const enc = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientId: p.body.id, startedAt: "2026-01-18T09:00:00Z" });
    const inc = await request(app)
      .post("/api/v1/incidents")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: p.body.id,
        encounterId: enc.body.id,
        medicationId: med.body.id,
        incidentType: "ADVERSE_REACTION",
        description: "Skin rash documented after treatment",
        severity: "MODERATE",
        causalityStatus: "SUSPECTED",
        occurredAt: "2026-01-18T10:00:00Z",
      });
    await request(app)
      .post(`/api/v1/incidents/${inc.body.incidentId}/interventions`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        interventionType: "DISCONTINUED",
        description: "Medication discontinued",
        performedAt: "2026-01-18T11:00:00Z",
      });
    await request(app)
      .post(`/api/v1/incidents/${inc.body.incidentId}/outcomes`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        outcomeStatus: "IMPROVED",
        description: "Improvement documented",
        observedAt: "2026-01-20T10:00:00Z",
      });
    await request(app)
      .post(`/api/v1/incidents/${inc.body.incidentId}/verify`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ decision: "VERIFIED" });

    return { patientId: p.body.id, medicationId: med.body.id, incidentId: inc.body.incidentId };
  }

  it("syncs verified experience without PHI, isolates patients, and recalls evidence-backed alert", async () => {
    const p1 = await seedPatientIncident("P001", "Alice Synthetic SecretName");
    const p2Res = await request(app)
      .post("/api/v1/patients")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientCode: "P002", displayName: "Bob Synthetic" });

    // Run outbox sync via admin endpoint (patient retain -> queues institutional -> run again)
    const run1 = await request(app)
      .post("/api/v1/admin/memory-sync/run")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(run1.status).toBe(200);
    expect(run1.body.processed).toBeGreaterThanOrEqual(1);

    await processPendingOutbox({ hindsightGateway: fakeHindsight });

    const patientMemories = fakeHindsight.patientBanks.get(`${hospital.id}:${p1.patientId}`);
    expect(patientMemories?.length).toBe(1);
    expect(patientMemories[0].content).not.toContain("Alice Synthetic SecretName");
    expect(patientMemories[0].content).toContain(`SOURCE_INCIDENT_ID: ${p1.incidentId}`);

    const instMemories = fakeHindsight.tenantBanks.get(hospital.id);
    expect(instMemories?.length).toBe(1);
    expect(instMemories[0].content).not.toContain(p1.patientId);

    // P001 medication review -> SUCCESS with verified evidence
    const reviewP1 = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: p1.patientId,
        medicationId: p1.medicationId,
        reviewContext: "Considering Amoxicillin",
      });
    expect(reviewP1.status).toBe(201);
    expect(reviewP1.body.retrievalStatus).toBe("SUCCESS");
    expect(reviewP1.body.alertCategory).toBe("HISTORICAL_INCIDENT_FOUND");
    expect(reviewP1.body.evidence.length).toBe(1);
    expect(reviewP1.body.evidence[0].sourceIncidentId).toBe(p1.incidentId);
    expect(reviewP1.body.limitations.length).toBeGreaterThanOrEqual(3);

    // Record clinician disposition & read alerts
    const dispRes = await request(app)
      .patch(`/api/v1/medication-reviews/${reviewP1.body.reviewId}/disposition`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ disposition: "ALTERNATIVE_CONSIDERED" });
    expect(dispRes.status).toBe(200);
    expect(dispRes.body.disposition).toBe("ALTERNATIVE_CONSIDERED");

    const alertsRes = await request(app)
      .get(`/api/v1/alerts/${p1.patientId}`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(alertsRes.status).toBe(200);
    expect(alertsRes.body.items.length).toBe(1);

    // P002 medication review -> EMPTY (strict patient memory isolation)
    const reviewP2 = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: p2Res.body.id,
        medicationId: p1.medicationId,
      });
    expect(reviewP2.status).toBe(201);
    expect(reviewP2.body.retrievalStatus).toBe("EMPTY");
    expect(reviewP2.body.evidence.length).toBe(0);
  });

  it("distinguishes Hindsight UNAVAILABLE from EMPTY and handles partial source resolution", async () => {
    const p1 = await seedPatientIncident("P001", "Alice Synthetic");

    // Simulate Hindsight outage during sync & recall
    fakeHindsight.unavailable = true;
    await processPendingOutbox({ hindsightGateway: fakeHindsight, maxAttempts: 2 });
    const syncJob = await MemorySync.findOne({ incidentId: p1.incidentId });
    expect(syncJob.status).toBe("RETRY");

    const unavailableRes = await request(app)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: p1.patientId,
        medicationId: p1.medicationId,
      });
    expect(unavailableRes.status).toBe(201);
    expect(unavailableRes.body.retrievalStatus).toBe("UNAVAILABLE");
    expect(unavailableRes.body.evidence.length).toBe(1);

    // Recover Hindsight, inject one unresolvable memory reference -> PARTIAL
    fakeHindsight.unavailable = false;
    const partialApp = createApp({
      hindsightGateway: createFakeHindsight({
        extraUnresolvableItem: {
          text: "Amoxicillin bogus memory",
          metadata: { source_incident_id: "00000000-0000-0000-0000-000000000999" },
          documentId: "00000000-0000-0000-0000-000000000999",
        },
      }),
    });

    const partialRes = await request(partialApp)
      .post("/api/v1/medication-reviews")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        patientId: p1.patientId,
        medicationId: p1.medicationId,
      });
    expect(partialRes.status).toBe(201);
    expect(partialRes.body.retrievalStatus).toBe("PARTIAL");
  });

  it("restricts admin memory-sync and audit endpoints by role", async () => {
    const doctorDenied = await request(app)
      .get("/api/v1/admin/memory-sync")
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(doctorDenied.status).toBe(403);

    const adminOk = await request(app)
      .get("/api/v1/admin/memory-sync")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminOk.status).toBe(200);

    const auditOk = await request(app)
      .get("/api/v1/admin/audit-logs")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(auditOk.status).toBe(200);
    expect(auditOk.body.items.length).toBeGreaterThanOrEqual(1);
  });

  it("maps Hindsight HTTP 404 bank-not-found to EMPTY instead of UNAVAILABLE", async () => {
    const { HindsightGateway } = await import("../src/integrations/hindsightClient.js");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ detail: "Bank not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });

    try {
      const gw = new HindsightGateway({ baseUrl: "https://mock.hindsight.local", apiKey: "test" });
      const res = await gw.recallPatient("t1", "p1", {
        query: "Amoxicillin",
        activeIngredient: "amoxicillin",
      });
      expect(res.memoryStatus).toBe("EMPTY");
      expect(res.items).toEqual([]);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("enforces tag isolation, string metadata, documents DELETE, and Reflect based_on.memories parsing in shared bank mode", async () => {
    const { HindsightGateway } = await import("../src/integrations/hindsightClient.js");
    const calls = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
      if (url.endsWith("/memories") && opts.method === "POST") {
        return new Response(JSON.stringify({ success: true, bank_id: "medrecall", items_count: 1 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/memories/recall")) {
        return new Response(
          JSON.stringify({
            results: [
              {
                text: "Patient p1 rash on Amoxicillin",
                document_id: "t_t1_p_p1_inc1_v2",
                tags: ["tenant:t1", "patient:p1", "scope:patient"],
                metadata: { tenant_id: "t1", patient_id: "p1", source_incident_id: "inc1" },
                scores: { final: 0.91 },
              },
              {
                text: "Cross-patient item that must be filtered client-side",
                document_id: "t_t1_p_p2_inc2_v1",
                tags: ["tenant:t1", "patient:p2", "scope:patient"],
                metadata: { tenant_id: "t1", patient_id: "p2", source_incident_id: "inc2" },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/reflect")) {
        return new Response(
          JSON.stringify({
            text: "Suspected Amoxicillin skin rash documented.",
            based_on: {
              memories: [
                {
                  id: "f1",
                  type: "world",
                  text: "Patient p1 rash",
                  document_id: "t_t1_p_p1_inc1_v2",
                  tags: ["tenant:t1", "patient:p1", "scope:patient"],
                  metadata: { tenant_id: "t1", patient_id: "p1", source_incident_id: "inc1" },
                },
                {
                  id: "f2",
                  type: "world",
                  text: "Leak item",
                  document_id: "t_t1_p_p2_inc2_v1",
                  tags: ["tenant:t1", "patient:p2", "scope:patient"],
                  metadata: { tenant_id: "t1", patient_id: "p2", source_incident_id: "inc2" },
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    try {
      const gw = new HindsightGateway({
        baseUrl: "https://api.hindsight.ai",
        apiKey: "test-key",
        bankId: "medrecall",
      });
      await gw.reconcilePatientMemory("t1", "p1", {
        documentId: "inc1_v2",
        content: "Verified Amoxicillin rash",
        metadata: { schema_version: 2, source_incident_id: "inc1" },
        supersededDocumentIds: ["inc1_v1"],
      });

      const deleteCall = calls.find((c) => c.method === "DELETE");
      expect(deleteCall.url).toContain("/v1/default/banks/medrecall/documents/t_t1_p_p1_inc1_v1");

      const retainCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/memories"));
      expect(retainCall.body.items[0].tags).toEqual(["tenant:t1", "patient:p1", "scope:patient"]);
      expect(retainCall.body.items[0].metadata.schema_version).toBe("2");
      expect(retainCall.body.items[0].metadata.reconciled).toBe("true");

      const recallRes = await gw.recallPatient("t1", "p1", {
        query: "Amoxicillin",
        activeIngredient: "amoxicillin",
      });
      expect(recallRes.memoryStatus).toBe("SUCCESS");
      expect(recallRes.items).toHaveLength(1);
      expect(recallRes.items[0].documentId).toBe("inc1_v2");

      const recallCall = calls.find((c) => c.url.endsWith("/memories/recall"));
      expect(recallCall.body.tags_match).toBe("all_strict");
      expect(recallCall.body.tags).toEqual(["tenant:t1", "patient:p1", "scope:patient"]);

      const reflectRes = await gw.reflectPatient("t1", "p1", { query: "Summarize Amoxicillin" });
      expect(reflectRes.status).toBe("ok");
      expect(reflectRes.basedOn).toHaveLength(1);
      expect(reflectRes.basedOn[0].document_id).toBe("inc1_v2");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
