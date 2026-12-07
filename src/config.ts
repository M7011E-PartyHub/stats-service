/**
 * Centralized runtime configuration loaded from environment variables.
 * Defaults match the local Docker Compose stack; in K3s these are injected
 * via Helm `values/stats-service.yaml` and `stats-service-secrets`.
 */
export const config = {
  /** HTTP port exposed by Express (must match containerPort 3005 in Helm values). */
  port: Number(process.env.PORT ?? 3005),

  /** PostgreSQL connection string for this service's dedicated `statsdb` database. */
  databaseUrl:
    process.env.DATABASE_URL ?? "postgres://partyhub:password@localhost:5432/statsdb",

  /** AMQP connection string for the shared RabbitMQ event bus. */
  rabbitmqUrl:
    process.env.RABBITMQ_URL ?? "amqp://partyhub:password@localhost:5672",
};