import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleGameFinished, handleUserDeleted } from "../src/consumers.js";

const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://partyhub:password@localhost:5432/statsdb";

let pool: Pool;
let dbAvailable = false;

beforeAll(async () => {
  pool = new Pool({
    connectionString: DATABASE_URL,
    connectionTimeoutMillis: 2000,
  });

  try {
    await pool.query("SELECT 1");
    const migrationsDir = path.resolve(process.cwd(), "migrations");
    for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      await pool.query(sql);
    }
    dbAvailable = true;
  } catch {
    dbAvailable = false;
  }
});

afterAll(async () => {
  await pool.end();
});

describe("RabbitMQ consumer handlers (PostgreSQL integration)", () => {
  it("stores a finished game and its player scores (including anonymous guests)", async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const gameId = crypto.randomUUID();
    const userId = `user-${crypto.randomUUID()}`;

    try {
      const inserted = await handleGameFinished(pool, {
        gameId,
        roomCode: "ABCDE",
        gameType: "trivia",
        startedAt: "2026-12-13T20:00:00.000Z",
        finishedAt: "2026-12-13T20:05:00.000Z",
        players: [
          { userId, score: 1200, rank: 1 },
          { guestId: "guest-1", score: 800, rank: 2 },
        ],
      });

      expect(inserted).toBe(true);

      const gamesRes = await pool.query("SELECT * FROM games WHERE id = $1", [gameId]);
      expect(gamesRes.rowCount).toBe(1);

      const scoresRes = await pool.query(
        "SELECT user_id, score, rank FROM player_scores WHERE game_id = $1 ORDER BY rank ASC",
        [gameId]
      );
      expect(scoresRes.rows).toEqual([
        { user_id: userId, score: 1200, rank: 1 },
        { user_id: null, score: 800, rank: 2 },
      ]);
    } finally {
      await pool.query("DELETE FROM games WHERE id = $1", [gameId]);
    }
  });

  it("skips player score inserts when the same game is delivered twice", async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const gameId = crypto.randomUUID();
    const userId = `user-${crypto.randomUUID()}`;
    const payload = {
      gameId,
      roomCode: "DUP01",
      gameType: "trivia",
      startedAt: "2026-12-13T20:00:00.000Z",
      finishedAt: "2026-12-13T20:05:00.000Z",
      players: [
        { userId, score: 1500, rank: 1 },
        { guestId: "guest-2", score: 500, rank: 2 },
      ],
    };

    try {
      const first = await handleGameFinished(pool, payload);
      const second = await handleGameFinished(pool, payload);

      expect(first).toBe(true);
      expect(second).toBe(false);

      const scoresRes = await pool.query(
        "SELECT COUNT(*)::int AS count FROM player_scores WHERE game_id = $1",
        [gameId]
      );
      expect(scoresRes.rows[0].count).toBe(2);
    } finally {
      await pool.query("DELETE FROM games WHERE id = $1", [gameId]);
    }
  });

  it("rolls back the entire transaction if a player score insert fails", async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const gameId = crypto.randomUUID();
    const duplicateUserId = `user-${crypto.randomUUID()}`;

    try {
      // Second player repeats the same userId -> violates UNIQUE (game_id, user_id)
      await expect(
        handleGameFinished(pool, {
          gameId,
          roomCode: "FAIL1",
          gameType: "trivia",
          startedAt: "2026-12-13T20:00:00.000Z",
          finishedAt: "2026-12-13T20:05:00.000Z",
          players: [
            { userId: duplicateUserId, score: 1000, rank: 1 },
            { userId: duplicateUserId, score: 900, rank: 2 },
          ],
        })
      ).rejects.toThrow();

      const gamesRes = await pool.query("SELECT * FROM games WHERE id = $1", [gameId]);
      const scoresRes = await pool.query(
        "SELECT * FROM player_scores WHERE game_id = $1",
        [gameId]
      );

      expect(gamesRes.rowCount).toBe(0);
      expect(scoresRes.rowCount).toBe(0);
    } finally {
      await pool.query("DELETE FROM games WHERE id = $1", [gameId]);
    }
  });

  it("anonymises a deleted user's scores while keeping ranks and other users intact", async (ctx) => {
    if (!dbAvailable) ctx.skip();

    const gameId = crypto.randomUUID();
    const deletedUserId = `user-${crypto.randomUUID()}`;
    const otherUserId = `user-${crypto.randomUUID()}`;

    try {
      await handleGameFinished(pool, {
        gameId,
        roomCode: "GDPR1",
        gameType: "trivia",
        startedAt: "2026-12-13T20:00:00.000Z",
        finishedAt: "2026-12-13T20:05:00.000Z",
        players: [
          { userId: deletedUserId, score: 2000, rank: 1 },
          { userId: otherUserId, score: 1500, rank: 2 },
        ],
      });

      await handleUserDeleted(pool, {
        userId: deletedUserId,
        deletedAt: "2026-12-13T21:00:00.000Z",
      });

      const scoresRes = await pool.query(
        "SELECT user_id, score, rank FROM player_scores WHERE game_id = $1 ORDER BY rank ASC",
        [gameId]
      );
      expect(scoresRes.rows).toEqual([
        { user_id: null, score: 2000, rank: 1 },
        { user_id: otherUserId, score: 1500, rank: 2 },
      ]);
    } finally {
      await pool.query("DELETE FROM games WHERE id = $1", [gameId]);
    }
  });
});