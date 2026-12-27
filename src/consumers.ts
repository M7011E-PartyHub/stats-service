import {
  EventBus,
  QUEUES,
  type GameFinishedData,
  type UserDeletedData,
} from "@partyhub/events";
import type { Pool } from "pg";
import { PostgresIdempotencyStore } from "./idempotency.js";

/**
 * Persists a completed game and its player scores inside a single transaction.
 * Returns `false` and skips score inserts if the game was already recorded.
 */
export async function handleGameFinished(
  pool: Pool,
  data: GameFinishedData
): Promise<boolean> {
  const { gameId, roomCode, gameType, players, startedAt, finishedAt } = data;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const gameResult = await client.query(
      `INSERT INTO games (id, room_code, game_type, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [gameId, roomCode, gameType, startedAt, finishedAt]
    );

    // Game already exists (duplicate delivery) — skip player_scores inserts
    if (gameResult.rowCount === 0) {
      await client.query("COMMIT");
      return false;
    }

    for (const player of players) {
      // Persist registered `userId`s and display names only; store guests anonymously as NULL
      // so no guest PII is stored in statsdb (GDPR data minimisation).
      const userId = player.userId ?? null;
      const rawName = (player as { displayName?: unknown }).displayName;
      const displayName =
        userId && typeof rawName === "string" && rawName.trim().length > 0
          ? rawName.trim().slice(0, 64)
          : null;

      await client.query(
        `INSERT INTO player_scores (game_id, user_id, display_name, score, rank)
         VALUES ($1, $2, $3, $4, $5)`,
        [gameId, userId, displayName, player.score, player.rank]
      );
    }

    await client.query("COMMIT");
    return true;
  } catch (err) {
    // Roll back the transaction and rethrow so EventBus nacks the message to the DLQ
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Anonymises all score rows belonging to a deleted user (GDPR unlinking)
 * while preserving match rows and other players' rankings.
 */
export async function handleUserDeleted(
  pool: Pool,
  data: UserDeletedData
): Promise<void> {
  await pool.query(
    "UPDATE player_scores SET user_id = NULL, display_name = NULL WHERE user_id = $1",
    [data.userId]
  );
}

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

  await bus.subscribe<"game.finished">(QUEUES.STATS_GAME_FINISHED, async (event) => {
    await handleGameFinished(pool, event.data);
  });

  await bus.subscribe<"user.deleted">(QUEUES.STATS_USER_DELETED, async (event) => {
    await handleUserDeleted(pool, event.data);
  });

  return bus;
}