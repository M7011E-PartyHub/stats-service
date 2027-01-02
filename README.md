# PartyHub — Stats Service

Node.js + TypeScript microservice that consumes completed game results and account deletions from RabbitMQ, stores match statistics in PostgreSQL (`statsdb`), and exposes leaderboard and personal match history APIs.

## Tech Stack

- **Runtime:** Node.js 22 + TypeScript (`Express`)
- **Database:** PostgreSQL (`statsdb` — `games`, `player_scores`, `processed_events`)
- **Messaging:** RabbitMQ via `@partyhub/events#v1.1.0`
- **Auth:** Keycloak JWKS JWT validation (RS256)
- **Metrics:** Prometheus (`/metrics` via `prom-client`)
- **Docs:** OpenAPI / Swagger UI at `/docs` and `/api/stats/docs`
- **Testing:** Vitest + Supertest

## Project Structure

```text
stats-service/
├── .github/workflows/ci.yml        # Calls shared CI/CD workflow in Infrastructure
├── migrations/
│   ├── 001_init.sql                # games, player_scores, and processed_events tables
│   └── 002_add_display_name.sql    # Adds display_name column to player_scores
├── src/
│   ├── routes/stats.ts             # /api/stats/leaderboard and /api/stats/me/history routes
│   ├── app.ts                      # Express app factory (/health, /metrics, /docs, /api/stats/*)
│   ├── auth.ts                     # Keycloak RS256 JWKS Bearer JWT middleware
│   ├── config.ts                   # Environment variable configuration
│   ├── consumers.ts                # RabbitMQ consumers (game.finished, user.deleted)
│   ├── db.ts                       # PostgreSQL Pool and startup migration runner
│   ├── idempotency.ts              # PostgreSQL-backed IdempotencyStore
│   ├── metrics.ts                  # prom-client HTTP metrics middleware and /metrics handler
│   ├── server.ts                   # Service entrypoint with SIGTERM/SIGINT graceful shutdown
│   └── swagger.ts                  # OpenAPI 3.0 specification
├── test/                           # Vitest + Supertest test suite
├── .env.example                    # Local environment template
└── Dockerfile                      # Multi-stage Node 22 Alpine build
```

## API Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness & readiness health check |
| `GET` | `/metrics` | Public (cluster-internal) | Prometheus metrics (`prom-client`: HTTP request count, duration histogram, active connections, default Node.js metrics) |
| `GET` | `/docs` (`/api/stats/docs`) | Public | Swagger / OpenAPI documentation |
| `GET` | `/api/stats/leaderboard` | Public | Paginated global leaderboard (`?page=1&limit=20`, returns `displayName`) |
| `GET` | `/api/stats/me/history` | Bearer JWT | Paginated personal match history (`?page=1&limit=20`) for the authenticated user |

## Consumed Events

| Queue | Routing Key | Behavior |
| :--- | :--- | :--- |
| `stats.game-finished` | `game.finished` | Persists game and player scores (including `displayName`) idempotently (`processed_events` with `ON CONFLICT DO NOTHING`). Guest PII is not stored (`user_id = NULL`). |
| `stats.user-deleted` | `user.deleted` | Anonymises all stored score rows belonging to the deleted `userId` (`user_id = NULL`, `display_name = NULL`) for GDPR compliance without breaking other players' ranks. |

## Observability & Graceful Shutdown

- **Prometheus Scraping:** Exposes `/metrics` via `prom-client` and is scraped automatically in K3s through the shared Helm chart `ServiceMonitor` (`metrics.enabled: true` in `Infrastructure/values/stats-service.yaml`).
- **Graceful Shutdown:** Handles `SIGTERM` and `SIGINT` by closing the HTTP server to drain in-flight requests, closing the RabbitMQ `EventBus` channel/connection cleanly, and ending the PostgreSQL connection pool before exiting.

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