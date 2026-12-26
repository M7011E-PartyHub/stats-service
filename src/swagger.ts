export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "PartyHub Stats Service API",
    version: "1.0.0",
    description: "Paginated global leaderboard and authenticated personal match history.",
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
    schemas: {
      LeaderboardEntry: {
        type: "object",
        properties: {
          displayName: { type: "string" },
          totalScore: { type: "integer" },
          gamesPlayed: { type: "integer" },
          rank: { type: "integer" },
        },
      },
      MatchHistoryEntry: {
        type: "object",
        properties: {
          gameId: { type: "string" },
          roomCode: { type: "string" },
          gameType: { type: "string" },
          score: { type: "integer" },
          rank: { type: "integer" },
          startedAt: { type: "string", format: "date-time" },
          finishedAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        summary: "Health check",
        responses: { "200": { description: "Service is healthy" } },
      },
    },
    "/api/stats/leaderboard": {
      get: {
        summary: "Get paginated global leaderboard",
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1, minimum: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20, minimum: 1, maximum: 100 } },
        ],
        responses: {
          "200": { description: "Paginated leaderboard" },
          "400": { description: "Invalid pagination parameters" },
        },
      },
    },
    "/api/stats/me/history": {
      get: {
        summary: "Get paginated personal match history for the authenticated user",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1, minimum: 1 } },
          { name: "limit", in: "query", schema: { type: "integer", default: 20, minimum: 1, maximum: 100 } },
        ],
        responses: {
          "200": { description: "Paginated personal match history" },
          "400": { description: "Invalid pagination parameters" },
          "401": { description: "Missing or invalid Bearer JWT" },
        },
      },
    },
  },
};