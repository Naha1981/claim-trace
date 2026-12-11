-- Users, organisations and tenant workspaces in PostgreSQL (replaces
-- .data/identity.json and .data/workspaces/<id>.json on hosts with a database).
--
-- Row-level security is FORCED, so it also binds the table owner the app
-- connects as. Every query runs in a transaction that sets its scope with
-- set_config(..., true):
--   app.workspace_id  one workspace row
--   app.tenant_id     one organisation's identity rows
--   app.identity_scope = 'service'  sign-in lookups across organisations
--     (an e-mail address is looked up before the organisation is known)
-- A query that forgets its scope sees no rows and cannot write any.
-- Fictional sample data only until real-data release is approved.

CREATE TABLE IF NOT EXISTS identity_tenants (
  tenant_id   TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS identity_users (
  user_id        TEXT PRIMARY KEY,
  tenant_id      TEXT NOT NULL REFERENCES identity_tenants(tenant_id),
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL,
  mfa            JSONB NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS identity_users_tenant ON identity_users (tenant_id);
-- Sign-up already refuses a second account with the same address, in any organisation.
CREATE UNIQUE INDEX IF NOT EXISTS identity_users_email ON identity_users (lower(email));

CREATE TABLE IF NOT EXISTS identity_sessions (
  session_id  TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES identity_users(user_id),
  tenant_id   TEXT NOT NULL REFERENCES identity_tenants(tenant_id),
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS identity_sessions_user ON identity_sessions (user_id);

-- Append-only: no UPDATE or DELETE policy exists for this table.
CREATE TABLE IF NOT EXISTS identity_audit (
  seq         BIGSERIAL PRIMARY KEY,
  audit_id    TEXT NOT NULL UNIQUE,
  tenant_id   TEXT NOT NULL,
  actor_id    TEXT NOT NULL,
  action      TEXT NOT NULL,
  details     JSONB,
  at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS identity_audit_tenant ON identity_audit (tenant_id, seq);

-- Id counter shared by the identity store (one row).
CREATE TABLE IF NOT EXISTS identity_meta (
  id   SMALLINT PRIMARY KEY CHECK (id = 1),
  seq  BIGINT NOT NULL
);

-- One row per workspace: the same snapshot the JSON file held, now in
-- PostgreSQL. version guards against two servers writing the same workspace.
CREATE TABLE IF NOT EXISTS workspace_state (
  workspace_id  TEXT PRIMARY KEY CHECK (workspace_id ~ '^ws_[a-f0-9]{32}$'),
  kind          TEXT NOT NULL CHECK (kind IN ('tenant', 'visitor')),
  state         JSONB NOT NULL,
  version       BIGINT NOT NULL CHECK (version >= 1),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (state->>'org_id' = workspace_id)
);

ALTER TABLE identity_tenants  ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_users    ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_audit    ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_meta     ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_state   ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity_tenants  FORCE ROW LEVEL SECURITY;
ALTER TABLE identity_users    FORCE ROW LEVEL SECURITY;
ALTER TABLE identity_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE identity_audit    FORCE ROW LEVEL SECURITY;
ALTER TABLE identity_meta     FORCE ROW LEVEL SECURITY;
ALTER TABLE workspace_state   FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS identity_tenants_scope ON identity_tenants;
CREATE POLICY identity_tenants_scope ON identity_tenants
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS identity_users_scope ON identity_users;
CREATE POLICY identity_users_scope ON identity_users
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS identity_sessions_scope ON identity_sessions;
CREATE POLICY identity_sessions_scope ON identity_sessions
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS identity_audit_read ON identity_audit;
CREATE POLICY identity_audit_read ON identity_audit FOR SELECT
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS identity_audit_append ON identity_audit;
CREATE POLICY identity_audit_append ON identity_audit FOR INSERT
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS identity_meta_scope ON identity_meta;
CREATE POLICY identity_meta_scope ON identity_meta
  USING (current_setting('app.identity_scope', true) = 'service')
  WITH CHECK (current_setting('app.identity_scope', true) = 'service');

DROP POLICY IF EXISTS workspace_state_scope ON workspace_state;
CREATE POLICY workspace_state_scope ON workspace_state
  USING (workspace_id = current_setting('app.workspace_id', true))
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true));
