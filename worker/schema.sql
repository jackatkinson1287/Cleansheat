-- The accounts database (Cloudflare D1). Times are Unix seconds.
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  customer TEXT UNIQUE,            -- Stripe customer that pays for this account's Pro
  created INTEGER NOT NULL,
  keep_history INTEGER NOT NULL DEFAULT 1 -- 0 when the customer has switched the history off
);
-- A sign-up or password reset waiting for its emailed code. Only the browser holding the ticket can use it.
CREATE TABLE codes (
  ticket TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,           -- signup | reset | none (looks the same from outside, but can never succeed)
  code TEXT NOT NULL,
  password TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX codes_email ON codes (email, created);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user);
-- One line per cleaned file. Never the file or anything in it.
CREATE TABLE history (
  id INTEGER PRIMARY KEY,
  user INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  rows INTEGER NOT NULL
);
CREATE INDEX history_user ON history (user, id);
