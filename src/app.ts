import express, { type RequestHandler } from "express";
import swaggerUi from "swagger-ui-express";
import type { Pool } from "pg";
import { config } from "./config.js";
import { createKeycloakAuth } from "./auth.js";
import { createStatsRouter } from "./routes/stats.js";
import { openApiSpec } from "./swagger.js";
import cors from 'cors';

export interface AppOptions {
  pool?: Pick<Pool, "query">;
  requireAuth?: RequestHandler;
}

export function createApp(options: AppOptions = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json());


  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "stats-service" });
  });

  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
  app.use("/api/stats/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

  if (options.pool) {
    const requireAuth =
      options.requireAuth ??
      createKeycloakAuth(config.keycloakIssuerUrl, config.keycloakJwksUri);
    app.use("/api/stats", createStatsRouter({ pool: options.pool, requireAuth }));
  }

  return app;
}