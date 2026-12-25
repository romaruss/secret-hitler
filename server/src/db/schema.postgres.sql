-- Secret Hitler Online — modern PostgreSQL schema (PostgreSQL 14+)
CREATE TABLE IF NOT EXISTS users (
  id                BIGSERIAL PRIMARY KEY,
  name              TEXT,
  email             TEXT,
  is_guest          BOOLEAN     NOT NULL DEFAULT false,
  auth_token_hash   TEXT,
  auth_token_expires TIMESTAMPTZ,
  passcode_hash     TEXT,
  passcode_expires  TIMESTAMPTZ,
  passcode_attempts INTEGER     NOT NULL DEFAULT 0,
  games_started     INTEGER     NOT NULL DEFAULT 0,
  games_finished    INTEGER     NOT NULL DEFAULT 0,
  games_quit        INTEGER     NOT NULL DEFAULT 0,
  last_seen_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS games (
  id                TEXT PRIMARY KEY,
  state             SMALLINT    NOT NULL DEFAULT 0,
  started_at        TIMESTAMPTZ,
  finished_at       TIMESTAMPTZ,
  player_count      INTEGER,
  player_ids        TEXT,
  player_names      TEXT,
  start_index       INTEGER,
  enacted_liberal   INTEGER     NOT NULL DEFAULT 0,
  enacted_fascist   INTEGER     NOT NULL DEFAULT 0,
  liberal_victory   BOOLEAN,
  win_method        TEXT,
  version           TEXT,
  history           JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feedback (
  id                BIGSERIAL PRIMARY KEY,
  user_id           BIGINT REFERENCES users(id) ON DELETE SET NULL,
  username          TEXT,
  report_type       TEXT,
  feedback          TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_name_lower_idx ON users (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
CREATE INDEX IF NOT EXISTS feedback_created_at_idx ON feedback (created_at DESC);
