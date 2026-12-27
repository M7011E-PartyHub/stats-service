import { Router, type RequestHandler } from "express";
import type { Pool } from "pg";

interface StatsRouterDeps {
  pool: Pick<Pool, "query">;
  requireAuth: RequestHandler;
}

function parsePositiveInt(value: unknown, fallback: number, max: number): number | null {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  if (parsed < 1 || parsed > max) return null;
  return parsed;
}

export function createStatsRouter({ pool, requireAuth }: StatsRouterDeps): Router {
  const router = Router();

  // GET /api/stats/leaderboard?page=1&limit=20
  router.get("/leaderboard", async (req, res) => {
    const page = parsePositiveInt(req.query.page, 1, 10_000);
    const limit = parsePositiveInt(req.query.limit, 20, 100);

    if (page === null || limit === null) {
      res.status(400).json({
        error: "Invalid pagination parameters: page must be >= 1 and limit must be between 1 and 100",
      });
      return;
    }

    const offset = (page - 1) * limit;

    try {
      const [rowsResult, countResult] = await Promise.all([
        pool.query(
          `SELECT
            COALESCE(
              (ARRAY_AGG(display_name ORDER BY created_at DESC) FILTER (WHERE display_name IS NOT NULL))[1],
              'Anonymous'
            ) AS "displayName",
            SUM(score)::int AS "totalScore",
            COUNT(*)::int AS "gamesPlayed",
            RANK() OVER (ORDER BY SUM(score) DESC)::int AS "rank"
          FROM player_scores
          WHERE user_id IS NOT NULL
          GROUP BY user_id
          ORDER BY "totalScore" DESC, user_id ASC
          LIMIT $1 OFFSET $2`,
          [limit, offset]
        ),
        pool.query(
          `SELECT COUNT(DISTINCT user_id)::int AS "total"
           FROM player_scores
           WHERE user_id IS NOT NULL`
        ),
      ]);

      const total = countResult.rows[0]?.total ?? 0;
      res.json({
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        items: rowsResult.rows,
      });
    } catch (err) {
      console.error("Error fetching leaderboard:", err);
      res.status(500).json({ error: "Failed to fetch leaderboard" });
    }
  });

  // GET /api/stats/me/history?page=1&limit=20 (JWT protected)
  router.get("/me/history", requireAuth, async (req, res) => {
    const userId = req.user!.sub;
    const page = parsePositiveInt(req.query.page, 1, 10_000);
    const limit = parsePositiveInt(req.query.limit, 20, 100);

    if (page === null || limit === null) {
      res.status(400).json({
        error: "Invalid pagination parameters: page must be >= 1 and limit must be between 1 and 100",
      });
      return;
    }

    const offset = (page - 1) * limit;

    try {
      const [rowsResult, countResult] = await Promise.all([
        pool.query(
          `SELECT
             g.id AS "gameId",
             g.room_code AS "roomCode",
             g.game_type AS "gameType",
             ps.score,
             ps.rank,
             g.started_at AS "startedAt",
             g.finished_at AS "finishedAt"
           FROM player_scores ps
           JOIN games g ON g.id = ps.game_id
           WHERE ps.user_id = $1
           ORDER BY g.finished_at DESC
           LIMIT $2 OFFSET $3`,
          [userId, limit, offset]
        ),
        pool.query(
          `SELECT COUNT(*)::int AS "total"
           FROM player_scores
           WHERE user_id = $1`,
          [userId]
        ),
      ]);

      const total = countResult.rows[0]?.total ?? 0;
      res.json({
        userId,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        matches: rowsResult.rows,
      });
    } catch (err) {
      console.error("Error fetching match history:", err);
      res.status(500).json({ error: "Failed to fetch match history" });
    }
  });

  return router;
}