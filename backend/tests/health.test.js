import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

describe("Phase 2 health and error envelope", () => {
  const app = createApp({
    hindsightGateway: {
      checkHealth: async () => "unavailable",
    },
  });

  it("GET /api/v1/health returns ok with X-Request-ID", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("GET /api/v1/health/ready reports dependency status without crashing", async () => {
    const res = await request(app).get("/api/v1/health/ready");
    expect(res.status).toBe(200);
    expect(["ok", "unavailable"]).toContain(res.body.database);
    expect(["ok", "unavailable"]).toContain(res.body.hindsight);
  });

  it("returns standard error envelope on unknown routes", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(res.body.error.requestId).toBeTruthy();
  });
});
