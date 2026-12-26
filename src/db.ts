import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { config } from "./config.js";

/**
 * Shared PostgreSQL connection pool for `statsdb`.
 * Reused across HTTP handlers, migrations, and RabbitMQ consumers.
 */
export const pool = new Pool({
  connectionString: config.databaseUrl,
});

/**
 * Runs all SQL migrations in `migrations/` idempotently on startup in filename order.
 */
export async function runMigrations(): Promise<void> {
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    await pool.query(sql);
  }
}