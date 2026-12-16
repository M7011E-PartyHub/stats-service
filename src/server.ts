import { createApp } from "./app.js";
import { config } from "./config.js";
import { pool, runMigrations } from "./db.js";
import { startConsumers } from "./consumers.js";

/**
 * Service entrypoint:
 * 1. Ensure database tables exist.
 * 2. Connect RabbitMQ consumers before accepting traffic.
 * 3. Start the HTTP server.
 */
async function main() {
  await runMigrations();
  await startConsumers(config.rabbitmqUrl, pool);

  const app = createApp({ pool });
  app.listen(config.port, () => {
    console.log(`stats-service listening on port ${config.port}`);
  });
}

// Exit with a non-zero code on startup failure so Kubernetes restarts the pod
main().catch((err) => {
  console.error("Failed to start stats-service:", err);
  process.exit(1);
});