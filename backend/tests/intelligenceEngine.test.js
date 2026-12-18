import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/middleware/auth.js";
import {
  Encounter,
  Hospital,
  MedicalKnowledgeCache,
  Medication,
  MedicationIncident,
  Patient,
  PatientAllergy,
  Prescription,
  User,
} from "../src/models/index.js";
import { runClinicalIntelligenceReview } from "../src/services/clinicalIntelligenceService.js";
import { assemblePatientContext } from "../src/services/patientContextService.js";
import { flushOverviewRefreshes } from "../src/services/patientOverviewService.js";
import { processPendingOutbox } from "../src/workers/memorySyncWorker.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

function makeStubFetch({ failOpenFda = false, rateLimitFaers = false } = {}) {
  return async (url) => {
    const s = String(url);
    if (s.includes("/rxcui.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ idGroup: { rxnormId: ["197361", "999999"] } }),
      };
    }
    if (s.includes("/related.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          relatedGroup: {
            conceptGroup: [
              { tty: "IN", conceptProperties: [{ name: "Amoxicillin" }, { name: "Clavulanate" }] },
              { tty: "BN", conceptProperties: [{ name: "Augmentin" }] },
            ],
          },
        }),
      };
    }
    if (s.includes("/properties.json")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ properties: { name: "amoxicillin / clavulanate", tty: "MIN" } }),
      };
    }
    if (s.includes("/rxclass/")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          rxclassMinConceptList: {
            rxclassMinConcept: [{ classType: "EPC", className: "Penicillin-class Antibacterial" }],
          },
        }),
      };
    }
    if (s.includes("dailymed.nlm.nih.gov")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              setid: "spl-amox-clav-001",
              title: "AUGMENTIN (amoxicillin and clavulanate potassium)",
              published_date: "2026-01-10",
              spl_version: 5,
            },
          ],
        }),
      };
    }
    if (s.includes("/label.json")) {
      if (failOpenFda) {
        return { ok: false, status: 503, headers: new Map(), json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              openfda: {
                spl_set_id: ["spl-amox-clav-001"],
                generic_name: ["AMOXICILLIN AND CLAVULANATE POTASSIUM"],
                brand_name: ["AUGMENTIN"],
              },
              effective_time: "20260110",
              contraindications: [
                "Contraindicated in patients with a history of serious hypersensitivity reactions to amoxicillin or penicillins.",
              ],
              warnings_and_precautions: ["Hypersensitivity reactions can be serious."],
              adverse_reactions: ["Diarrhea, rash, urticaria."],
              drug_interactions: [
                "Concomitant use with warfarin may increase prothrombin time / INR; monitor closely.",
              ],
            },
          ],
        }),
      };
    }
    if (s.includes("/event.json")) {
      if (rateLimitFaers) {
        return {
          ok: false,
          status: 429,
          headers: { get: () => "0" },
          json: async () => ({}),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          meta: { last_updated: "2026-11-01" },
          results: [
            { term: "RASH", count: 4200 },
            { term: "DIARRHOEA", count: 3100 },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

describe("Phase 2-6: Dual-Source Clinical Intelligence, Knowledge Caching, PHI Redaction & Patient Overview", () => {
  const hindsightStore = new Map();
  const fakeHindsight = {
    async checkHealth() {
      return "ok";
    },
    async retainPatientExperience(tenantId, patientId, payload) {
      const k = `${tenantId}:${patientId}`;
      const list = hindsightStore.get(k) || [];
      list.push(payload);
      hindsightStore.set(k, list);
      return { bankId: k, documentRef: payload.documentId };
    },
    async reconcilePatientMemory(tenantId, patientId, payload) {
      return this.retainPatientExperience(tenantId, patientId, payload);
    },
    async retainInstitutionalSignal(_tenantId, payload) {
      return { bankId: "inst", documentRef: payload.documentId };
    },
    async recallPatient(tenantId, patientId) {
      const k = `${tenantId}:${patientId}`;
      const list = hindsightStore.get(k) || [];
      return {
        memoryStatus: list.length ? "SUCCESS" : "EMPTY",
        items: list.map((d) => ({
          text: d.content,
          metadata: d.metadata,
          documentId: d.documentId,
        })),
        error: null,
      };
    },
    async reflectPatient() {
      return { status: "unavailable", summary: "", basedOn: [] };
    },
  };

  let app;
  let hospital;
  let otherHospital;
  let doctor;
  let doctorToken;
  let patientUser;
  let patientToken;
  let otherDoctorToken;
  let patient;
  let medAugmentin;
  let medWarfarin;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    hindsightStore.clear();
    await clearTestDatabase();
    app = createApp({ hindsightGateway: fakeHindsight });

    hospital = await Hospital.create({ name: "Intel Demo Hospital" });
    otherHospital = await Hospital.create({ name: "External Clinic" });
    const passwordHash = await hashPassword("Pass@1234");

    [doctor] = await User.create([
      {
        hospitalId: hospital.id,
        name: "Dr. Rao",
        email: "doc@intel.demo",
        passwordHash,
        role: "DOCTOR",
      },
      {
        hospitalId: otherHospital.id,
        name: "Dr. Other",
        email: "doc@other.demo",
        passwordHash,
        role: "DOCTOR",
      },
    ]);

    patient = await Patient.create({
      hospitalId: hospital.id,
      patientCode: "INT-001",
      displayName: "Meera Patient Secret",
      dateOfBirth: new Date("1985-05-15T00:00:00Z"),
      gender: "Female",
      contactEmail: "meera.secret@example.com",
      contactPhone: "+1-555-888-9999",
      medicalHistorySummary: "Atrial fibrillation on anticoagulation; prior beta-lactam sensitivity.",
    });

    patientUser = await User.create({
      hospitalId: hospital.id,
      name: "Meera Patient Secret",
      email: "meera@intel.demo",
      passwordHash,
      role: "PATIENT",
      patientId: patient.id,
    });

    [medAugmentin, medWarfarin] = await Medication.create([
      {
        normalizedIngredient: "amoxicillin-clavulanate",
        ingredients: ["amoxicillin", "clavulanate"],
        genericName: "Amoxicillin-Clavulanate",
        brandName: "Augmentin",
      },
      {
        normalizedIngredient: "warfarin",
        ingredients: ["warfarin"],
        genericName: "Warfarin",
        brandName: "Coumadin",
      },
    ]);

    const enc = await Encounter.create({
      hospitalId: hospital.id,
      patientId: patient.id,
      clinicianId: doctor.id,
      department: "Cardiology",
      startedAt: new Date("2026-10-01T09:00:00Z"),
    });

    await Prescription.create({
      hospitalId: hospital.id,
      patientId: patient.id,
      encounterId: enc.id,
      medicationId: medWarfarin.id,
      prescriberId: doctor.id,
      doseValue: 5,
      doseUnit: "mg",
      frequency: "DAILY",
      route: "ORAL",
      status: "ACTIVE",
      startAt: new Date("2026-10-01T09:15:00Z"),
    });

    await PatientAllergy.create({
      hospitalId: hospital.id,
      patientId: patient.id,
      normalizedIngredient: "amoxicillin",
      reactionDescription: "Patient Meera Patient Secret (+1-555-888-9999) developed urticaria",
      severity: "MODERATE",
      verificationStatus: "VERIFIED",
      recordedBy: doctor.id,
    });

    const login = async (email) =>
      (await request(app).post("/api/v1/auth/login").send({ email, password: "Pass@1234" })).body
        .accessToken;
    doctorToken = await login("doc@intel.demo");
    otherDoctorToken = await login("doc@other.demo");
    patientToken = await login(patientUser.email);
  });

  it("assembles Source A context, syncs verified allergy/Rx without PHI into Hindsight, and enforces overview RBAC", async () => {
    // Trigger prescription + allergy memory sync
    const medAmoxRes = await request(app)
      .post("/api/v1/medications")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ genericName: "Metformin", brandName: "Glucophage" });
    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({ patientId: patient.id, startedAt: "2026-10-10T09:00:00Z" });
    await request(app)
      .post("/api/v1/prescriptions")
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        encounterId: encRes.body.id,
        medicationId: medAmoxRes.body.id,
        doseValue: 500,
        doseUnit: "mg",
        frequency: "BID",
        route: "ORAL",
        startAt: "2026-10-10T09:30:00Z",
      });

    await request(app)
      .post(`/api/v1/patients/${patient.id}/allergies`)
      .set("Authorization", `Bearer ${doctorToken}`)
      .send({
        substanceName: "Ibuprofen",
        reactionDescription: "Meera Patient Secret reported meera.secret@example.com bronchospasm",
        severity: "SEVERE",
        verificationStatus: "VERIFIED",
      });

    await processPendingOutbox({ hindsightGateway: fakeHindsight, hospitalId: hospital.id });
    const syncedDocs = hindsightStore.get(`${hospital.id}:${patient.id}`) || [];
    expect(syncedDocs.some((d) => d.documentId.startsWith("allergy_"))).toBe(true);
    expect(syncedDocs.some((d) => d.documentId.startsWith("rx_"))).toBe(true);
    for (const d of syncedDocs) {
      expect(d.content).not.toContain("Meera Patient Secret");
      expect(d.content).not.toContain("meera.secret@example.com");
    }

    const ctx = await assemblePatientContext({ hospitalId: hospital.id, patientId: patient.id });
    expect(ctx.demographics.ageYears).toBeGreaterThanOrEqual(40);
    expect(ctx.activePrescriptions.length).toBe(2);
    expect(ctx.allergies.length).toBe(2);
    expect(ctx.missingInformation.some((m) => m.field === "organFunction")).toBe(true);

    // Clinician overview + refresh + RBAC/tenant isolation
    const ovRes = await request(app)
      .get(`/api/v1/patients/${patient.id}/overview`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.overviewJson.activeMedications.length).toBe(2);

    const refreshRes = await request(app)
      .post(`/api/v1/patients/${patient.id}/overview/refresh`)
      .set("Authorization", `Bearer ${doctorToken}`);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.contextVersion).toBeGreaterThanOrEqual(2);

    // Patient & cross-tenant doctor cannot access internal clinician overview/context
    const patOv = await request(app)
      .get(`/api/v1/patients/${patient.id}/overview`)
      .set("Authorization", `Bearer ${patientToken}`);
    expect(patOv.status).toBe(403);
    const crossTenantOv = await request(app)
      .get(`/api/v1/patients/${patient.id}/overview`)
      .set("Authorization", `Bearer ${otherDoctorToken}`);
    expect(crossTenantOv.status).toBe(403);
    await flushOverviewRefreshes();
  });

  it("combines Source A & Source B with combo-ingredient allergy matching, FDA label DDI mention, FAERS non-causation, cache hits, and LLM claim rejection", async () => {
    const tmpSider = path.join(os.tmpdir(), `medrecall-sider-${Date.now()}.tsv`);
    await fs.writeFile(tmpSider, "amoxicillin\tC0011900\tMaculopapular eruption\n", "utf8");

    try {
      const fetchFn = makeStubFetch();
      const reviewRes = await runClinicalIntelligenceReview({
        hospitalId: hospital.id,
        patientId: patient.id,
        medicationId: medAugmentin.id,
        clinicianId: doctor.id,
        reviewContext: "Respiratory tract infection",
        hindsightGateway: fakeHindsight,
        fetchFn,
        allowExternalKnowledge: true,
        // Unsafe LLM output with invented percentage & nonexistent citation must be rejected cleanly
        llmSynthesizer: async () => ({
          summary: "Patient has an 87% risk and this drug definitely caused the reaction.",
          citedSourceIds: ["nonexistent-id"],
        }),
      });

      expect(reviewRes.retrievalStatus).toBe("SUCCESS");
      // Amoxicillin allergy matches Amoxicillin-Clavulanate via combination ingredient splitting
      expect(reviewRes.allergies.length).toBe(1);
      expect(reviewRes.allergies[0].normalizedIngredient).toBe("amoxicillin");

      // Official FDA label Drug Interactions matched active Warfarin prescription
      expect(reviewRes.intelligence.drugInteractionFindings.labelSectionInteractions.length).toBe(1);
      expect(reviewRes.intelligence.drugInteractionFindings.labelSectionInteractions[0].evidenceSource).toBe(
        "OFFICIAL_DRUG_LABELING"
      );

      // FAERS carries explicit non-causation limitation
      expect(reviewRes.intelligence.adverseEffectEvidence.faersSignals.status).toBe("AVAILABLE");
      expect(reviewRes.intelligence.adverseEffectEvidence.faersSignals.limitation).toMatch(
        /do not establish causality/i
      );

      // Unsupported LLM synthesis was rejected & logged in limitations without breaking deterministic output
      expect(reviewRes.summary).not.toContain("87%");
      expect(reviewRes.limitations.some((l) => /AI synthesis output failed/i.test(l))).toBe(true);

      // DailyMed/OpenFDA SPL deduped (same splSetId spl-amox-clav-001)
      expect(reviewRes.intelligence.contraindicationsAndWarnings.dailyMedEntries.length).toBe(0);

      // Second run hits MedicalKnowledgeCache without upstream failures
      const cachedCount = await MedicalKnowledgeCache.countDocuments({});
      expect(cachedCount).toBeGreaterThanOrEqual(3);

      // Partial knowledge availability & 429 rate-limit fallback
      const partialRes = await runClinicalIntelligenceReview({
        hospitalId: hospital.id,
        patientId: patient.id,
        medicationId: medWarfarin.id,
        clinicianId: doctor.id,
        hindsightGateway: fakeHindsight,
        fetchFn: makeStubFetch({ failOpenFda: true, rateLimitFaers: true }),
        allowExternalKnowledge: true,
        forceRefreshKnowledge: true,
      });
      expect(partialRes.retrievalStatus).toBe("PARTIAL");
      expect(partialRes.intelligence.dataAvailabilityAndLimitations.knowledgeProviders.openfdaLabel.status).toBe(
        "KNOWLEDGE_UNAVAILABLE"
      );
      expect(partialRes.intelligence.dataAvailabilityAndLimitations.knowledgeProviders.openfdaFaers.status).toBe(
        "KNOWLEDGE_UNAVAILABLE"
      );

      // Also verify MedicationIncident match with null medicationId works via description fallback
      const enc = await Encounter.findOne({ hospitalId: hospital.id, patientId: patient.id });
      await MedicationIncident.create({
        hospitalId: hospital.id,
        patientId: patient.id,
        encounterId: enc.id,
        medicationId: null,
        incidentType: "ADVERSE_REACTION",
        description: "[Reported medication: Amoxil] Rash after dose",
        severity: "MILD",
        causalityStatus: "UNASSESSED",
        verificationStatus: "PENDING_REVIEW",
        reportedSource: "PATIENT_REPORTED",
      });
      const unlinkedRes = await runClinicalIntelligenceReview({
        hospitalId: hospital.id,
        patientId: patient.id,
        medicationId: medAugmentin.id,
        clinicianId: doctor.id,
        hindsightGateway: fakeHindsight,
        fetchFn,
        allowExternalKnowledge: false,
      });
      expect(unlinkedRes.unverifiedCandidates.length).toBe(1);
    } finally {
      await fs.rm(tmpSider, { force: true }).catch(() => {});
    }
  });
});
