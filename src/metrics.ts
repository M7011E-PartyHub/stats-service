import type { NextFunction, Request, Response } from "express";
import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from "prom-client";

/**
 * Creates a self-contained Prometheus Registry, HTTP instrumentation middleware,
 * and `/metrics` route handler. Uses a dedicated Registry per call so tests
 * calling `createApp()` multiple times stay isolated.
 */
export function createMetrics(serviceName = "stats-service") {
  const register = new Registry();
  register.setDefaultLabels({ service: serviceName });

  // Collects Node.js CPU, memory, event loop lag, and GC metrics
  collectDefaultMetrics({ register });

  const httpRequestsTotal = new Counter({
    name: "http_requests_total",
    help: "Total number of HTTP requests",
    labelNames: ["method", "route", "status_code"] as const,
    registers: [register],
  });

  const httpRequestDurationSeconds = new Histogram({
    name: "http_request_duration_seconds",
    help: "Duration of HTTP requests in seconds",
    labelNames: ["method", "route", "status_code"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });

  const httpActiveConnections = new Gauge({
    name: "http_active_connections",
    help: "Number of active in-flight HTTP connections",
    registers: [register],
  });

  function metricsMiddleware(req: Request, res: Response, next: NextFunction) {
    // Avoid self-scraping noise in request counters
    if (req.path === "/metrics") {
      return next();
    }

    httpActiveConnections.inc();
    const start = process.hrtime.bigint();

    res.on("finish", () => {
      httpActiveConnections.dec();
      const durationSeconds = Number(process.hrtime.bigint() - start) / 1e9;
      const route =
        req.route?.path
          ? `${req.baseUrl}${req.route.path}`
          : req.path || "unknown";
      const labels = {
        method: req.method,
        route,
        status_code: String(res.statusCode),
      };

      httpRequestsTotal.inc(labels);
      httpRequestDurationSeconds.observe(labels, durationSeconds);
    });

    next();
  }

  async function metricsHandler(_req: Request, res: Response) {
    res.set("Content-Type", register.contentType);
    res.end(await register.metrics());
  }

  return { register, metricsMiddleware, metricsHandler };
}