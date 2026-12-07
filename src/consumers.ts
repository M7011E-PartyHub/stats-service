import { EventBus, QUEUES } from "@partyhub/events";
import type { Pool } from "pg";
import { PostgresIdempotencyStore } from "./idempotency.js";

/**
 * Connects to RabbitMQ and registers durable consumers for `stats-service`.
 * Uses PostgreSQL-backed idempotency so re-delivered events are never double-counted.
 */
export async function startConsumers(
  rabbitmqUrl: string,
  pool: Pool
): Promise<EventBus> {
  const bus = new EventBus({
    url: rabbitmqUrl,
    idempotencyStore: new PostgresIdempotencyStore(pool),
  });

  await bus.connect();

  // 1. Consume `game.finished` events to persist match results and player scores
  await bus.subscribe<"game.finished">(QUEUES.STATS_GAME_FINISHED, async (event) => {
    const { gameId, roomCode, gameType, players, startedAt, finishedAt } = event.data;

    // Wrap the game insert and all player score inserts in a single transaction
    // so a mid-loop failure leaves no partial/corrupted match data in the DB.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      await client.query(
        `INSERT INTO games (id, room_code, game_type, started_at, finished_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [gameId, roomCode, gameType, startedAt, finishedAt]
      );

      for (const player of players) {
        // Persist registered `userId`s only; store guests anonymously as NULL
        // so no guest PII is stored in statsdb (GDPR data minimisation).
        const userId = player.userId ?? null;
        await client.query(
          `INSERT INTO player_scores (game_id, user_id, score, rank)
           VALUES ($1, $2, $3, $4)`,
          [gameId, userId, player.score, player.rank]
        );
      }

      await client.query("COMMIT");
    } catch (err) {
      // Roll back the transaction and rethrow so EventBus nacks the message to the DLQ
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  });

  // 2. Consume `user.deleted` events for GDPR cascading deletion
  await bus.subscribe<"user.deleted">(QUEUES.STATS_USER_DELETED, async (event) => {
    const { userId } = event.data;
    await pool.query("DELETE FROM player_scores WHERE user_id = $1", [userId]);
  });

  return bus;
}