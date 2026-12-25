-- Secret Hitler Online — modern SQLite schema (SQLite 3.35+)
CREATE TABLE IF NOT EXISTS users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT,
  email             TEXT,
  is_guest          INTEGER     NOT NULL DEFAULT 0,
  auth_token_hash   TEXT,
  auth_token_expires TEXT,
  passcode_hash     TEXT,
  passcode_expires  TEXT,
  passcode_attempts INTEGER     NOT NULL DEFAULT 0,
  games_started     INTEGER     NOT NULL DEFAULT 0,
  games_finished    INTEGER     NOT NULL DEFAULT 0,
  games_quit        INTEGER     NOT NULL DEFAULT 0,
  last_seen_at      TEXT,
  created_at        TEXT        NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT        NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS games (
  id                TEXT PRIMARY KEY,
  state             INTEGER     NOT NULL DEFAULT 0,
  started_at        TEXT,
  finished_at       TEXT,
  player_count      INTEGER,
  player_ids        TEXT,
  player_names      TEXT,
  start_index       INTEGER,
  enacted_liberal   INTEGER     NOT NULL DEFAULT 0,
  enacted_fascist   INTEGER     NOT NULL DEFAULT 0,
  liberal_victory   INTEGER,
  win_method        TEXT,
  version           TEXT,
  history           TEXT,
  created_at        TEXT        NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT        NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS feedback (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username          TEXT,
  report_type       TEXT,
  feedback          TEXT,
  created_at        TEXT        NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS users_name_lower_idx ON users (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
CREATE INDEX IF NOT EXISTS feedback_created_at_idx ON feedback (created_at DESC);
