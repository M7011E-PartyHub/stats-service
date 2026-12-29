import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";

describe("GET /metrics", () => {
  it("exposes Prometheus metrics and tracks HTTP requests", async () => {
    const app = createApp();

    // Trigger a request so HTTP counters/histograms have at least one sample
    await request(app).get("/health").expect(200);

    const res = await request(app).get("/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.text).toContain("process_cpu_");
    expect(res.text).toContain('http_requests_total{method="GET",route="/health",status_code="200",service="stats-service"} 1');
    expect(res.text).toContain("http_request_duration_seconds_bucket");
    expect(res.text).toContain("http_active_connections");
  });
});