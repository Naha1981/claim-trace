-- Row-level security for the reconciliation tables (003_reconciliation.sql).
-- The application already filters every query by tenant_id; this makes the
-- database refuse another insurer's rows too, like every other tenant table.
-- A query sees rows only for app.tenant_id, set per transaction by
-- server/reconciliation.ts. The retention sweep, which erases expired personal
-- values for every insurer, runs with app.identity_scope = 'service'.
-- Safe to run on every start.
ALTER TABLE recon_events          ENABLE ROW LEVEL SECURITY;
ALTER TABLE recon_events          FORCE ROW LEVEL SECURITY;
ALTER TABLE recon_personal_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE recon_personal_values FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recon_events_scope ON recon_events;
CREATE POLICY recon_events_scope ON recon_events
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

DROP POLICY IF EXISTS recon_personal_values_scope ON recon_personal_values;
CREATE POLICY recon_personal_values_scope ON recon_personal_values
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));
