-- The key that turns a tenant id into its workspace id (server/workspaceIsolation.ts).
-- It used to live only in .data/workspace-signing-key. On a host without a
-- persistent disk a restart made a new key, so the same insurer mapped to a new,
-- empty workspace and its stored rows became unreachable. With a database the
-- key now lives here, written once, and every server start reads the same key.
-- Safe to run on every start.
CREATE TABLE IF NOT EXISTS workspace_signing_key (
  id          SMALLINT PRIMARY KEY CHECK (id = 1),
  key         BYTEA NOT NULL CHECK (octet_length(key) = 32),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE workspace_signing_key ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_signing_key FORCE ROW LEVEL SECURITY;

-- Service scope only. No UPDATE or DELETE policy: once written, the key never changes.
DROP POLICY IF EXISTS workspace_signing_key_read ON workspace_signing_key;
CREATE POLICY workspace_signing_key_read ON workspace_signing_key FOR SELECT
  USING (current_setting('app.identity_scope', true) = 'service');
DROP POLICY IF EXISTS workspace_signing_key_write ON workspace_signing_key;
CREATE POLICY workspace_signing_key_write ON workspace_signing_key FOR INSERT
  WITH CHECK (current_setting('app.identity_scope', true) = 'service');
