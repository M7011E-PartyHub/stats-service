import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

// Verifies the K3s liveness/readiness probe endpoint responds with 200 OK
describe("GET /health", () => {
  it("returns 200 ok", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", service: "stats-service" });
  });
});