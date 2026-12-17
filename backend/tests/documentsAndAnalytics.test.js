import fs from "node:fs/promises";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { MedicationIncident, MemorySync, Patient } from "../src/models/index.js";
import { seedSyntheticDemoData } from "../src/services/seedService.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

describe("Module 4: Document Upload/Extraction Approval, Safety Insights, and Synthetic Seed", () => {
  const app = createApp({
    hindsightGateway: { checkHealth: async () => "unavailable" },
  });

  let doctorToken;
  let adminToken;
  let patientToken;
  let p1;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await fs.rm(env.uploadDir, { recursive: true, force: true });
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    await seedSyntheticDemoData();

    const login = async (email) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password: "Pass@1234" });
      return res.body.accessToken;
    };

    doctorToken = await login("doctor@medrecall.demo");
    adminToken = await login("admin@medrecall.demo");
    patientToken = await login("patient@medrecall.demo");
    p1 = await Patient.findOne({ patientCode: "P001" });
  });

  it("rejects invalid files and gates extracted facts behind clinician approval", async () => {
    // Reject invalid extension / spoofed PDF magic bytes
    const badRes = await request(app)
      .post("/api/v1/documents")
      .set("Authorization", `Bearer ${doctorToken}`)
      .field("patientId", p1.id)
      .attach("file", Buffer.from("not-a-real-pdf"), "fake.pdf");
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.code).toBe("INVALID_FILE");

    const beforeIncidents = await MedicationIncident.countDocuments({ patientId: p1.id });

    // Upload valid clinical discharge summary .txt
    const noteText = [
      "Discharge Summary",
      "Medication: Amoxicillin 500 mg",
      "Suspected moderate skin rash observed after initiation.",
      "Medication was discontinued and symptoms improved.",
    ].join("\n");

    const uploadRes = await request(app)
      .post("/api/v1/documents")
      .set("Authorization", `Bearer ${doctorToken}`)
      .field("patientId", p1.id)
      .attach("file", Buffer.from(noteText, "utf8"), "discharge_note.txt");

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.document.extractionStatus).toBe("EXTRACTED");
    expect(uploadRes.body.document.verificationStatus).toBe("PENDING_REVIEW");
    expect(uploadRes.body.extraction.extractedJson.incidentType).toBe("ADVERSE_REACTION");
    expect(uploadRes.body.extraction.extractedJson.causalityStatus).not.toBe("CONFIRMED");

    // Unapproved draft MUST NOT enter clinical incidents
    const midIncidents = await MedicationIncident.countDocuments({ patientId: p1.id });
    expect(midIncidents).toBe(beforeIncidents);

    // Fetch review draft
    const reviewRes = await request(app)
      .get(`/api/v1/documents/${uploadRes.body.document.id}/review`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.extraction.status).toBe("PENDING_REVIEW");

    // Clinician approves extraction -> creates verified incident + outbox job
    const approveRes = await request(app)
      .post(`/api/v1/documents/${uploadRes.body.document.id}/approve`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        decision: "CORRECTED",
        incidentType: "ADVERSE_REACTION",
        description: "Verified rash from discharge summary",
        severity: "MODERATE",
        causalityStatus: "SUSPECTED",
      });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.incident.sourceDocumentId).toBe(uploadRes.body.document.id);
    expect(approveRes.body.memorySyncStatus).toBe("PENDING");

    const syncJob = await MemorySync.findOne({ incidentId: approveRes.body.incident.id });
    expect(syncJob).toBeTruthy();
  });

  it("computes de-identified institutional patterns for Admin only and role-scoped dashboard metrics", async () => {
    const patternRes = await request(app)
      .get("/api/v1/analytics/patterns?windowDays=365")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(patternRes.status).toBe(200);
    expect(patternRes.body.signals.length).toBe(1);
    expect(patternRes.body.signals[0].normalizedIngredient).toBe("amoxicillin");
    expect(patternRes.body.signals[0].caseCount).toBe(3);
    expect(patternRes.body.suppressedGroupsCount).toBe(1); // Metformin (1 case) suppressed
    expect(JSON.stringify(patternRes.body.signals)).not.toContain(p1.id);
    expect(JSON.stringify(patternRes.body.signals)).not.toContain("Ananya Sharma");
    expect(patternRes.body.limitations.length).toBeGreaterThanOrEqual(2);

    const docDeniedPatterns = await request(app)
      .get("/api/v1/analytics/patterns?windowDays=365")
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(docDeniedPatterns.status).toBe(403);

    const patientDeniedPatterns = await request(app)
      .get("/api/v1/analytics/patterns?windowDays=365")
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patientDeniedPatterns.status).toBe(403);

    const dashRes = await request(app)
      .get("/api/v1/analytics/dashboard")
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.patientCount).toBe(4);
    expect(dashRes.body.verifiedIncidentsCount).toBe(4);
    expect(dashRes.body.pendingReviewsCount).toBe(1);
  });
});
