-- Stores a player's display name for the public leaderboard (NULL for guests or GDPR-deleted users).
ALTER TABLE player_scores
  ADD COLUMN IF NOT EXISTS display_name VARCHAR(64);