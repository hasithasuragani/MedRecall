import express from "express";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { hashPassword, requireAuth, requireRoles } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { requestIdMiddleware } from "../src/middleware/requestId.js";
import { AuditLog, Hospital, Patient, User } from "../src/models/index.js";
import { clearTestDatabase, setupTestDatabase, teardownTestDatabase } from "./testDb.js";

describe("Module 1: Models, Auth/RBAC, and Audit Trail", () => {
  const app = createApp({
    hindsightGateway: { checkHealth: async () => "unavailable" },
  });

  let hospital;
  let doctor;
  let inactiveUser;

  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    hospital = await Hospital.create({ name: "Mercy Demo Hospital" });
    const passwordHash = await hashPassword("Pass@1234");
    doctor = await User.create({
      hospitalId: hospital.id,
      name: "Dr. Asha Rao",
      email: "asha@mercy.demo",
      passwordHash,
      role: "DOCTOR",
      isActive: true,
    });
    inactiveUser = await User.create({
      hospitalId: hospital.id,
      name: "Disabled User",
      email: "disabled@mercy.demo",
      passwordHash,
      role: "PHARMACIST",
      isActive: false,
    });
  });

  it("rejects unauthenticated GET /api/v1/me with 401", async () => {
    const res = await request(app).get("/api/v1/me");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("authenticates user, returns profile on /me, refreshes token, and records audit", async () => {
    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: "asha@mercy.demo",
      password: "Pass@1234",
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.accessToken).toBeTruthy();
    expect(loginRes.body.refreshToken).toBeTruthy();
    expect(loginRes.body.user.role).toBe("DOCTOR");
    expect(loginRes.body.user.hospitalName).toBe("Mercy Demo Hospital");

    const meRes = await request(app)
      .get("/api/v1/me")
      .set("Authorization", `Bearer ${loginRes.body.accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.id).toBe(doctor.id);
    expect(meRes.body.hospitalId).toBe(hospital.id);

    const refreshRes = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: loginRes.body.refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    const audit = await AuditLog.findOne({ action: "AUTH_LOGIN", actorId: doctor.id });
    expect(audit).toBeTruthy();
    expect(audit.outcome).toBe("SUCCESS");
  });

  it("rejects wrong password and inactive user with 401 and audit failure", async () => {
    const badRes = await request(app).post("/api/v1/auth/login").send({
      email: "asha@mercy.demo",
      password: "WrongPassword",
    });
    expect(badRes.status).toBe(401);

    const inactiveRes = await request(app).post("/api/v1/auth/login").send({
      email: inactiveUser.email,
      password: "Pass@1234",
    });
    expect(inactiveRes.status).toBe(401);

    const failureLogs = await AuditLog.find({ action: "AUTH_LOGIN", outcome: "FAILURE" });
    expect(failureLogs.length).toBe(2);
  });

  it("enforces role guard and logs DENIED audit on role mismatch", async () => {
    const guardApp = express();
    guardApp.use(requestIdMiddleware);
    guardApp.get("/admin-only", requireAuth, requireRoles("ADMIN"), (_req, res) => {
      res.json({ ok: true });
    });
    guardApp.use(errorHandler);

    const loginRes = await request(app).post("/api/v1/auth/login").send({
      email: "asha@mercy.demo",
      password: "Pass@1234",
    });

    const deniedRes = await request(guardApp)
      .get("/admin-only")
      .set("Authorization", `Bearer ${loginRes.body.accessToken}`);
    expect(deniedRes.status).toBe(403);
    expect(deniedRes.body.error.code).toBe("FORBIDDEN");

    const deniedAudit = await AuditLog.findOne({
      action: "ACCESS_DENIED_ROLE",
      actorId: doctor.id,
    });
    expect(deniedAudit).toBeTruthy();
    expect(deniedAudit.outcome).toBe("DENIED");
  });

  it("enforces UUID keys and tenant-scoped unique patientCode", async () => {
    const p1 = await Patient.create({
      hospitalId: hospital.id,
      patientCode: "P001",
      displayName: "Synthetic Patient One",
    });
    expect(p1.id).toMatch(/^[0-9a-f-]{36}$/i);

    await expect(
      Patient.create({
        hospitalId: hospital.id,
        patientCode: "P001",
        displayName: "Duplicate Code Same Tenant",
      })
    ).rejects.toThrow();
  });
});
