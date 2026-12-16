-- Phase 2 F-15: the audit trails are append-only in the database itself.
-- Before this, the application role could UPDATE or DELETE audit_log rows of its own
-- organisation (the row-level policy was FOR ALL). Now:
--   * row-level policies on audit_log allow only SELECT and INSERT (no UPDATE/DELETE policy);
--   * a trigger refuses UPDATE, DELETE and TRUNCATE on audit_log and identity_audit, so a
--     change fails loudly instead of silently touching 0 rows.
-- Not destructive: no rows, columns or tables are changed or removed. Safe to run on every start.
-- Note: a table owner can still drop these triggers. Running the app as a role that does not
-- own the tables (see docs/release) removes that last path; this file is the in-database guard.

CREATE OR REPLACE FUNCTION ct_refuse_audit_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_APPEND_ONLY: % on % is refused; audit records cannot be changed or removed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['audit_log', 'identity_audit'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only_rows', t);
      EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION ct_refuse_audit_change()', t || '_append_only_rows', t);
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_append_only_truncate', t);
      EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION ct_refuse_audit_change()', t || '_append_only_truncate', t);
    END IF;
  END LOOP;

  IF to_regclass('audit_log') IS NOT NULL THEN
    -- Same policy name as 006 (read side), so start-up checks still find it; 006 re-creates it
    -- as FOR ALL on every start, and this file then narrows it again.
    DROP POLICY IF EXISTS audit_log_org_scope ON audit_log;
    DROP POLICY IF EXISTS audit_log_org_append ON audit_log;
    CREATE POLICY audit_log_org_scope ON audit_log FOR SELECT
      USING (org_id = current_setting('app.org_id', true));
    CREATE POLICY audit_log_org_append ON audit_log FOR INSERT
      WITH CHECK (org_id = current_setting('app.org_id', true));
  END IF;
END
$$;
