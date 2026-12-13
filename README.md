# PartyHub — Stats Service

Node.js + TypeScript microservice that consumes completed game results and account deletions from RabbitMQ, stores match statistics in PostgreSQL (`statsdb`), and exposes leaderboard and personal match history APIs.

## Tech Stack

- **Runtime:** Node.js 22 + TypeScript (`Express`)
- **Database:** PostgreSQL (`statsdb` — `games`, `player_scores`, `processed_events`)
- **Messaging:** RabbitMQ via `@partyhub/events#v1.0.0`
- **Auth:** Keycloak JWKS JWT validation (RS256)
- **Docs:** OpenAPI / Swagger UI at `/docs`
- **Testing:** Vitest + Supertest

## Project Structure

```text
stats-service/
├── .github/workflows/ci.yml   # Calls shared CI/CD workflow in Infrastructure
├── migrations/
│   └── 001_init.sql           # games, player_scores, and processed_events tables
├── src/
│   ├── app.ts                 # Express app factory (/health, /docs, /api/stats/*)
│   ├── config.ts              # Environment variable configuration
│   ├── consumers.ts           # RabbitMQ consumers (game.finished, user.deleted)
│   ├── db.ts                  # PostgreSQL Pool and startup migration runner
│   ├── idempotency.ts         # PostgreSQL-backed IdempotencyStore
│   └── server.ts              # Service entrypoint
├── test/                      # Vitest + Supertest test suite
├── .env.example               # Local environment template
└── Dockerfile                 # Multi-stage Node 22 Alpine build
```

## API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness & readiness health check |
| `GET` | `/docs` | Public | Swagger / OpenAPI documentation |
| `GET` | `/api/stats/leaderboard` | Public | Paginated global leaderboard (`?page=1&limit=20`) |
| `GET` | `/api/stats/me/history` | Bearer JWT | Authenticated user's personal match history |

## Consumed Events

| Queue | Routing Key | Behavior |
| :--- | :--- | :--- |
| `stats.game-finished` | `game.finished` | Persists game and player scores idempotently (`processed_events` with `ON CONFLICT DO NOTHING`). Guest PII is not stored (`user_id = NULL`). |
| `stats.user-deleted` | `user.deleted` | Deletes or anonymises all stored score rows belonging to the deleted `userId` (GDPR). |

## Environment Variables

Copy `.env.example` to `.env` for local development:

| Variable | Description | Local Default |
| :--- | :--- | :--- |
| `PORT` | HTTP server port | `3005` |
| `DATABASE_URL` | PostgreSQL connection string (`statsdb`) | `postgres://partyhub:password@localhost:5432/statsdb` |
| `RABBITMQ_URL` | RabbitMQ AMQP URL | `amqp://partyhub:password@localhost:5672` |
| `KEYCLOAK_ISSUER_URL` | Keycloak realm issuer URL | `http://localhost:8080/realms/partyhub` |
| `KEYCLOAK_JWKS_URI` | Keycloak JWKS endpoint | `http://localhost:8080/realms/partyhub/protocol/openid-connect/certs` |

## Local Development & Scripts

Requires local PostgreSQL (`statsdb`) and RabbitMQ running via `Infrastructure/deploy/local` (`docker compose up -d`).

```bash
npm install
npm run dev       # Start dev server with watch mode (tsx)
npm run build     # Compile TypeScript to dist/
npm test          # Run Vitest test suite
npm run migrate   # Run SQL migrations manually
```

## Docker & Deployment

Merging to `main` triggers `.github/workflows/ci.yml`, which calls `M7011E-PartyHub/Infrastructure/.github/workflows/service-ci.yml@main`:
1. Runs `npm ci` and `npm test`.
2. Builds and pushes `ghcr.io/m7011e-partyhub/stats-service:<sha>`.
3. Bumps `image.tag` in `Infrastructure/values/stats-service.yaml`.
4. **Argo CD** automatically syncs the release to K3s in the `partyhub` namespace.
