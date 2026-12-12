-- Row-level security that actually binds on the core tables from 001.
-- 001 only ENABLEd row-level security, with no policy and no FORCE, so the app
-- (which owns the tables) was not bound by it and isolation was application
-- code alone (WHERE org_id = $1). Each table now has a policy on org_id and is
-- FORCEd, so even the owning app role sees and writes only the organisation set
-- in app.org_id for its connection (server/store.ts). A connection with no
-- organisation set sees nothing and can write nothing.
-- Safe to run on every start.

ALTER TABLE org_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_config FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_config_org_scope ON org_config;
CREATE POLICY org_config_org_scope ON org_config
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_org_scope ON users;
CREATE POLICY users_org_scope ON users
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_sources FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS data_sources_org_scope ON data_sources;
CREATE POLICY data_sources_org_scope ON data_sources
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE evidence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS evidence_items_org_scope ON evidence_items;
CREATE POLICY evidence_items_org_scope ON evidence_items
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE loss_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE loss_register FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS loss_register_org_scope ON loss_register;
CREATE POLICY loss_register_org_scope ON loss_register
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE decisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS decisions_org_scope ON decisions;
CREATE POLICY decisions_org_scope ON decisions
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_entries_org_scope ON ledger_entries;
CREATE POLICY ledger_entries_org_scope ON ledger_entries
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE consent_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_policies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS consent_policies_org_scope ON consent_policies;
CREATE POLICY consent_policies_org_scope ON consent_policies
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE claims_preview ENABLE ROW LEVEL SECURITY;
ALTER TABLE claims_preview FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS claims_preview_org_scope ON claims_preview;
CREATE POLICY claims_preview_org_scope ON claims_preview
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_log_org_scope ON audit_log;
CREATE POLICY audit_log_org_scope ON audit_log
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));
