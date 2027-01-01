-- Sealed evidence originals live in PostgreSQL, not only on the container's
-- local disk, so they survive a redeploy (a fresh container reads them back).
-- One row per (store, content hash): store_key is 'original' for the core
-- store or the ws_ workspace id for a tenant/visitor workspace, matching the
-- content-addressed file layout this replaces. Bytes are verified by
-- recomputing their SHA-256 on every read; nothing here trusts a stored hash.
--
-- Row-level security is forced. A row is visible only inside its own scope:
--   app.workspace_id = store_key        (tenant/visitor workspace transaction)
--   store_key = 'original' with app.org_id set   (core store connection)
--   app.identity_scope = 'service'      (backup/retention jobs, server-side only)
-- Safe to run on every start.
CREATE TABLE IF NOT EXISTS evidence_original_store (
  store_key    TEXT NOT NULL,
  content_hash TEXT NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  bytes        BYTEA NOT NULL,
  byte_size    INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 5242880),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (store_key, content_hash)
);

ALTER TABLE evidence_original_store ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_original_store FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS evidence_original_store_scope ON evidence_original_store;
CREATE POLICY evidence_original_store_scope ON evidence_original_store
  USING (
    store_key = nullif(current_setting('app.workspace_id', true), '')
    OR (store_key = 'original' AND nullif(current_setting('app.org_id', true), '') IS NOT NULL)
    OR nullif(current_setting('app.identity_scope', true), '') = 'service'
  )
  WITH CHECK (
    store_key = nullif(current_setting('app.workspace_id', true), '')
    OR (store_key = 'original' AND nullif(current_setting('app.org_id', true), '') IS NOT NULL)
    OR nullif(current_setting('app.identity_scope', true), '') = 'service'
  );
