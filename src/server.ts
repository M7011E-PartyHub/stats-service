import { createApp } from "./app.js";
import { config } from "./config.js";
import { pool, runMigrations } from "./db.js";
import { startConsumers } from "./consumers.js";

/**
 * Service entrypoint:
 * 1. Ensure database tables exist.
 * 2. Connect RabbitMQ consumers before accepting traffic.
 * 3. Start the HTTP server and register graceful shutdown handlers.
 */
async function main() {
  await runMigrations();
  const bus = await startConsumers(config.rabbitmqUrl, pool);

  const app = createApp({ pool });
  const server = app.listen(config.port, () => {
    console.log(`stats-service listening on port ${config.port}`);
  });

  // Kubernetes sends SIGTERM during rolling updates and pod evictions:
  // stop accepting new requests, finish in-flight work, then close RabbitMQ and Postgres.
  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, draining stats-service...`);

    const forceExit = setTimeout(() => {
      console.error("Graceful shutdown timed out, forcing exit");
      process.exit(1);
    }, 10_000);
    forceExit.unref();

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await bus.close().catch((err) => console.error("Error closing EventBus:", err));
    await pool.end().catch((err) => console.error("Error closing Postgres pool:", err));

    console.log("stats-service shut down cleanly");
    process.exit(0);
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

// Exit with a non-zero code on startup failure so Kubernetes restarts the pod
main().catch((err) => {
  console.error("Failed to start stats-service:", err);
  process.exit(1);
});