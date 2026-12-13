-- Stores completed game metadata received from `game.finished` events.
-- Uses the upstream `gameId` UUID as primary key so duplicate inserts can be ignored safely.
CREATE TABLE IF NOT EXISTS games (
  id UUID PRIMARY KEY,
  room_code VARCHAR(16) NOT NULL,
  game_type VARCHAR(64) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Stores per-player scores and final rankings for each completed game.
-- Deleting a game automatically cleans up its associated score rows (ON DELETE CASCADE).
CREATE TABLE IF NOT EXISTS player_scores (
  id BIGSERIAL PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  -- NULL for guest players (no guest PII stored) or anonymised deleted users (GDPR)
  user_id VARCHAR(128),
  score INTEGER NOT NULL,
  rank INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Prevents duplicate score rows for the same registered user in the same game
  -- (PostgreSQL treats NULLs as distinct, so multiple guest/anonymised rows are still allowed)
  UNIQUE (game_id, user_id)
);

-- Speeds up personal match history lookups and GDPR user deletions
CREATE INDEX IF NOT EXISTS idx_player_scores_user_id ON player_scores(user_id);
-- Speeds up joining scores back to game records
CREATE INDEX IF NOT EXISTS idx_player_scores_game_id ON player_scores(game_id);

-- Tracks RabbitMQ event IDs that have already been processed so re-delivered
-- messages are skipped even across pod restarts or multiple replicas.
CREATE TABLE IF NOT EXISTS processed_events (
  event_id VARCHAR(128) PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);