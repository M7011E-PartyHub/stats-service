import express from "express";

/**
 * Creates and configures the Express application without starting the HTTP listener.
 * Exported as a factory so Supertest can test routes in isolation without binding a port.
 */
export function createApp() {
  const app = express();
  app.use(express.json());

  // Health endpoint required by K3s liveness and readiness probes (shared Helm chart)
  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok", service: "stats-service" });
  });

  return app;
}