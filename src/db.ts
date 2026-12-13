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
 * Runs the initial SQL schema migration idempotently on startup.
 * Uses `CREATE TABLE IF NOT EXISTS` so multiple replicas can boot safely.
 */
export async function runMigrations(): Promise<void> {
  const migrationPath = path.resolve(process.cwd(), "migrations/001_init.sql");
  const sql = fs.readFileSync(migrationPath, "utf8");
  await pool.query(sql);
}