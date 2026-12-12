-- Saved state for subsystems that used to keep a JSON file in the data folder
-- (server/stateDb.ts): the v1 workspace API, agents, address checks, telco
-- reports and observability. One row each. On a host without a persistent disk
-- the files were lost on every restart; with a database they live here.
-- Service scope only (forced row-level security). Records inside keep their own
-- tenant ids and the API filters on them, as before.
-- Safe to run on every start.
CREATE TABLE IF NOT EXISTS app_state (
  name        TEXT PRIMARY KEY CHECK (name ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- TEXT, not JSONB: the exact bytes are kept. Some saved records carry digests over
  -- their own JSON text, and JSONB would reorder keys and break them.
  state       TEXT NOT NULL,
  version     BIGINT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE app_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_state FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_state_service ON app_state;
CREATE POLICY app_state_service ON app_state
  USING (current_setting('app.identity_scope', true) = 'service')
  WITH CHECK (current_setting('app.identity_scope', true) = 'service');
