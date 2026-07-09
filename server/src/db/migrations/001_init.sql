CREATE TABLE IF NOT EXISTS discussions (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  models JSONB NOT NULL,
  rounds INTEGER NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS turns (
  id TEXT PRIMARY KEY,
  discussion_id TEXT NOT NULL REFERENCES discussions(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  alias TEXT NOT NULL,
  round INTEGER NOT NULL,
  phase TEXT NOT NULL,
  status TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  latency_ms INTEGER,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS turns_discussion_round_idx ON turns (discussion_id, round, created_at);

CREATE TABLE IF NOT EXISTS discussion_events (
  id BIGSERIAL PRIMARY KEY,
  discussion_id TEXT NOT NULL REFERENCES discussions(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS discussion_events_discussion_id_idx ON discussion_events (discussion_id, id);

CREATE TABLE IF NOT EXISTS briefs (
  discussion_id TEXT PRIMARY KEY REFERENCES discussions(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
