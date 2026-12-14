-- Insurer traffic-light routing (server/claimRouting.ts): each insurer
-- workspace's rule catalogue, assessments, review records, payment records,
-- routing audit and idempotency replays. One row per workspace.
--
-- Before this, routing lived in one JSON blob for every insurer together
-- (a file, or one service-scope app_state row). Now each insurer's routing is
-- its own row, guarded by FORCED row-level security: a transaction sees and
-- writes only the workspace it set with
--   set_config('app.workspace_id', <workspace>, true)
-- A connection that sets no workspace sees no rows and cannot write any. There
-- is no service-scope policy: no code path reads routing across insurers.
--
-- Writes carry a version check (UPDATE ... WHERE version = $n), so two servers
-- never overwrite each other's review decisions silently.
-- Fictional sample data only until real-data release is approved.
-- Safe to run on every start.

CREATE TABLE IF NOT EXISTS claim_routing_state (
  workspace_id  TEXT PRIMARY KEY CHECK (length(workspace_id) BETWEEN 1 AND 200),
  -- TEXT, not JSONB: the exact bytes are kept, as in app_state. Review and
  -- assessment records carry digests over their own inputs.
  state         TEXT NOT NULL,
  version       BIGINT NOT NULL CHECK (version >= 1),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE claim_routing_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_routing_state FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS claim_routing_state_workspace ON claim_routing_state;
CREATE POLICY claim_routing_state_workspace ON claim_routing_state
  USING (workspace_id = current_setting('app.workspace_id', true))
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true));
