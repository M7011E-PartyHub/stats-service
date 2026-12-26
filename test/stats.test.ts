import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createApp } from "../src/app";
import { createAuthMiddleware } from "../src/auth";

const ISSUER = "http://localhost:8080/realms/partyhub";

describe("Stats REST API", () => {
  let validToken: string;
  let requireAuth: ReturnType<typeof createAuthMiddleware>;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key";
    jwk.alg = "RS256";

    requireAuth = createAuthMiddleware({
      issuer: ISSUER,
      getKey: createLocalJWKSet({ keys: [jwk] }),
    });

    validToken = await new SignJWT({
      preferred_username: "alice",
      realm_access: { roles: ["player"] },
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-key" })
      .setSubject("user-123")
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(privateKey);
  });

  it("GET /docs serves Swagger UI", async () => {
    const app = createApp();
    const res = await request(app).get("/docs/");
    expect(res.status).toBe(200);
    expect(res.text).toContain("Swagger UI");
  });

  it("GET /api/stats/leaderboard returns paginated results without exposing userId", async () => {
    const mockPool = {
      query: vi
        .fn()
        .mockResolvedValueOnce({
          rows: [{ displayName: "Alice", totalScore: 1500, gamesPlayed: 2, rank: 1 }],
        })
        .mockResolvedValueOnce({ rows: [{ total: 1 }] }),
    };

    const app = createApp({ pool: mockPool, requireAuth });
    const res = await request(app).get("/api/stats/leaderboard?page=1&limit=10");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
      items: [{ displayName: "Alice", totalScore: 1500, gamesPlayed: 2, rank: 1 }],
    });
    expect(res.body.items[0]).not.toHaveProperty("userId");
  });

  it("GET /api/stats/leaderboard returns 400 on invalid pagination params (REQ7)", async () => {
    const mockPool = { query: vi.fn() };
    const app = createApp({ pool: mockPool, requireAuth });

    const res1 = await request(app).get("/api/stats/leaderboard?page=0&limit=20");
    expect(res1.status).toBe(400);

    const res2 = await request(app).get("/api/stats/leaderboard?page=1&limit=999");
    expect(res2.status).toBe(400);

    expect(mockPool.query).not.toHaveBeenCalled();
  });

  it("GET /api/stats/me/history returns 401 without a Bearer token (REQ7)", async () => {
    const mockPool = { query: vi.fn() };
    const app = createApp({ pool: mockPool, requireAuth });

    const res = await request(app).get("/api/stats/me/history");
    expect(res.status).toBe(401);
  });

  it("GET /api/stats/me/history returns 401 with an invalid token (REQ7)", async () => {
    const mockPool = { query: vi.fn() };
    const app = createApp({ pool: mockPool, requireAuth });

    const res = await request(app)
      .get("/api/stats/me/history")
      .set("Authorization", "Bearer not-a-valid-jwt");
    expect(res.status).toBe(401);
  });

  it("GET /api/stats/me/history returns authenticated user's matches", async () => {
    const mockPool = {
      query: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            gameId: "game-1",
            roomCode: "ABCDE",
            gameType: "trivia",
            score: 1200,
            rank: 1,
            startedAt: "2026-12-16T10:00:00.000Z",
            finishedAt: "2026-12-16T10:05:00.000Z",
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ total: 1 }],
      }),
      
    };

    const app = createApp({ pool: mockPool, requireAuth });
    const res = await request(app)
      .get("/api/stats/me/history")
      .set("Authorization", `Bearer ${validToken}`);

    expect(res.status).toBe(200);
    expect(res.body.userId).toBe("user-123");
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    expect(res.body.total).toBe(1);
    expect(res.body.totalPages).toBe(1);
    expect(res.body.matches).toHaveLength(1);
    expect(mockPool.query).toHaveBeenNthCalledWith(1, expect.any(String), ["user-123", 20, 0]);
    expect(mockPool.query).toHaveBeenNthCalledWith(2, expect.any(String), ["user-123"]);
  });

  it("GET /api/stats/me/history returns 400 on invalid pagination params", async () => {
    const mockPool = { query: vi.fn() };
    const app = createApp({ pool: mockPool, requireAuth });

    const res = await request(app)
      .get("/api/stats/me/history?page=0&limit=500")
      .set("Authorization", `Bearer ${validToken}`);

    expect(res.status).toBe(400);
    expect(mockPool.query).not.toHaveBeenCalled();
  });
});