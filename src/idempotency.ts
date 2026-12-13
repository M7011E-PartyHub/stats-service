import type { IdempotencyStore } from "@partyhub/events";
import type { Pool } from "pg";

/**
 * PostgreSQL-backed implementation of `@partyhub/events`'s `IdempotencyStore`.
 * Unlike the default in-memory store, this persists processed event IDs in
 * `processed_events` so deduplication survives pod restarts and scales across replicas.
 */
export class PostgresIdempotencyStore implements IdempotencyStore {
  constructor(private readonly pool: Pool) {}

  /** Returns true if an event with this ID has already been processed. */
  async has(eventId: string): Promise<boolean> {
    const res = await this.pool.query(
      "SELECT 1 FROM processed_events WHERE event_id = $1",
      [eventId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  /**
   * Records an event ID as processed.
   * `ON CONFLICT DO NOTHING` prevents race-condition errors if two replicas
   * attempt to record the same event ID simultaneously.
   */
  async add(eventId: string): Promise<void> {
    await this.pool.query(
      "INSERT INTO processed_events (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING",
      [eventId]
    );
  }
}