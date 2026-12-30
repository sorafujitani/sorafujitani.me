CREATE TABLE IF NOT EXISTS readers (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  message TEXT NOT NULL CHECK (length(message) <= 200),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'denied', 'revoked')),
  requested_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  revision INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS readers_by_status ON readers (status, updated_at DESC, id DESC);
