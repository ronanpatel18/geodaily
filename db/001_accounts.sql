CREATE TABLE players (
  id uuid PRIMARY KEY,
  username text NOT NULL,
  password_hash text NOT NULL,
  recovery_digest text
);
CREATE UNIQUE INDEX players_username ON players (lower(username));

CREATE TABLE player_sessions (
  digest text PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON player_sessions (expires_at);
CREATE INDEX sessions_player ON player_sessions (player_id);

CREATE TABLE daily_attempts (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES players ON DELETE CASCADE,
  game_date date NOT NULL,
  relaxed boolean NOT NULL,
  locations jsonb NOT NULL,
  result jsonb,
  UNIQUE (player_id, game_date)
);

CREATE TABLE auth_limits (
  bucket text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX limits_expiry ON auth_limits (expires_at);
