-- Collision rules (Fraud Network Investigation, Phase 2).
--
-- Where claims meet: the same doctor, parlour, agent, bank account, phone,
-- address or payer across claims, rated against peers. Each result is a lead
-- for a person to check, never a finding of wrongdoing.
--
-- Tables:
-- * claim_fact             claim-level fields the rules need (dates, area,
--                          office, claimant link). Parties stay in claim_party
--                          (migration 008). Written once per claim.
-- * collision_rule_config  settings per tenant, one row per change (append-only),
--                          newest wins. Thresholds are illustrative until set on
--                          the insurer's own past claims.
-- * lead_flag              one row per lead. The pattern can be re-measured
--                          (last_seen_at, measure, claims) and the review status
--                          changes; who raised it and why never change.
-- * lead_flag_event        every status change, append-only.
--
-- Forced row-level security by tenant, as in migrations 004 and 008. Retention
-- runs in service scope. Safe to run on every start.

CREATE TABLE IF NOT EXISTS claim_fact (
  tenant_id          text        NOT NULL,
  claim_ref          text        NOT NULL CHECK (length(claim_ref) BETWEEN 1 AND 120),
  policy_token       text        CHECK (policy_token IS NULL OR policy_token ~ '^[0-9a-f]{64}$'),
  death_date         date,
  inception_date     date,
  registered_date    date,
  province           text        NOT NULL DEFAULT '' CHECK (length(province) <= 80),
  dha_office         text        NOT NULL DEFAULT '' CHECK (length(dha_office) <= 120),
  -- Link signals found between claimant and deceased; NULL when not checkable.
  claimant_link      text[],
  parlour_informant  boolean,
  source             text        NOT NULL,
  captured_at        timestamptz NOT NULL DEFAULT now(),
  captured_by        text        NOT NULL,
  retain_until       timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, claim_ref)
);
CREATE INDEX IF NOT EXISTS claim_fact_due ON claim_fact (retain_until);

CREATE TABLE IF NOT EXISTS collision_rule_config (
  tenant_id   text        NOT NULL,
  version     integer     NOT NULL CHECK (version >= 1),
  config      jsonb       NOT NULL,
  note        text        NOT NULL CHECK (length(note) BETWEEN 3 AND 500),
  set_by      text        NOT NULL,
  set_role    text        NOT NULL,
  set_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, version)
);

CREATE TABLE IF NOT EXISTS lead_flag (
  tenant_id         text        NOT NULL,
  lead_id           text        NOT NULL CHECK (lead_id LIKE 'lfl\_%'),
  -- rule, form and subject token: the same pattern found again updates this row.
  fingerprint       text        NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  rule              text        NOT NULL CHECK (rule ~ '^[a-j]$'),
  rule_label        text        NOT NULL,
  variant           text        NOT NULL DEFAULT '',
  pattern           text        NOT NULL,
  subject_kind      text        NOT NULL,
  subject_label     text        NOT NULL,          -- a mask, initials or an organisation name
  claim_refs        text[]      NOT NULL CHECK (cardinality(claim_refs) >= 1),
  matched           jsonb       NOT NULL,          -- [{claim_ref, role, label, source}]
  measure           jsonb       NOT NULL,          -- rate, peer rate or book baseline
  match_confidence  numeric(3,2) NOT NULL CHECK (match_confidence BETWEEN 0 AND 1),
  match_basis       text        NOT NULL,
  strength          text        NOT NULL CHECK (strength IN ('moderate', 'strong')),
  innocent          text        NOT NULL CHECK (length(innocent) >= 10),
  next_check        text        NOT NULL,
  hold              boolean     NOT NULL,          -- recommend holding the payment until a person looks
  hold_reason       text,
  thresholds        text        NOT NULL DEFAULT 'illustrative' CHECK (thresholds IN ('illustrative', 'calibrated')),
  config_version    integer     NOT NULL DEFAULT 0,
  status            text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'looking', 'explained', 'referred')),
  status_note       text,
  status_by         text,
  status_at         timestamptz,
  first_raised_at   timestamptz NOT NULL,
  last_seen_at      timestamptz NOT NULL,
  -- Set when a later run no longer finds the pattern (for example a setting changed).
  not_seen_since    timestamptz,
  PRIMARY KEY (tenant_id, lead_id),
  UNIQUE (tenant_id, fingerprint),
  CHECK (hold = false OR hold_reason IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS lead_flag_claims ON lead_flag USING gin (claim_refs);
CREATE INDEX IF NOT EXISTS lead_flag_status ON lead_flag (tenant_id, status, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS lead_flag_event (
  tenant_id    text        NOT NULL,
  lead_id      text        NOT NULL,
  from_status  text        NOT NULL,
  to_status    text        NOT NULL CHECK (to_status IN ('open', 'looking', 'explained', 'referred')),
  note         text        NOT NULL CHECK (length(note) BETWEEN 3 AND 1000),
  actor_id     text        NOT NULL,
  actor_role   text        NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES lead_flag (tenant_id, lead_id)
);
CREATE INDEX IF NOT EXISTS lead_flag_event_lead ON lead_flag_event (tenant_id, lead_id, at);

-- Guards. Config versions and status events are append-only. A lead's origin
-- (rule, subject, when first raised) never changes, and it is never deleted.
-- claim_fact rows are written once and deleted only after their retention date.
DROP TRIGGER IF EXISTS collision_rule_config_no_change ON collision_rule_config;
CREATE TRIGGER collision_rule_config_no_change BEFORE UPDATE OR DELETE ON collision_rule_config FOR EACH ROW EXECUTE FUNCTION party_append_only();
DROP TRIGGER IF EXISTS lead_flag_event_no_change ON lead_flag_event;
CREATE TRIGGER lead_flag_event_no_change BEFORE UPDATE OR DELETE ON lead_flag_event FOR EACH ROW EXECUTE FUNCTION party_append_only();

CREATE OR REPLACE FUNCTION lead_flag_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'lead_flag rows are never deleted';
  END IF;
  IF NEW.lead_id IS DISTINCT FROM OLD.lead_id OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint OR NEW.rule IS DISTINCT FROM OLD.rule
     OR NEW.variant IS DISTINCT FROM OLD.variant OR NEW.subject_kind IS DISTINCT FROM OLD.subject_kind OR NEW.first_raised_at IS DISTINCT FROM OLD.first_raised_at
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'lead_flag: who raised a lead and why never changes';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS lead_flag_guard ON lead_flag;
CREATE TRIGGER lead_flag_guard BEFORE UPDATE OR DELETE ON lead_flag FOR EACH ROW EXECUTE FUNCTION lead_flag_guard();

CREATE OR REPLACE FUNCTION claim_fact_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.retain_until >= now() THEN
      RAISE EXCEPTION 'claim_fact rows are deleted only after their retention date';
    END IF;
    RETURN OLD;
  END IF;
  -- Only the retention date may change, and only later.
  IF (to_jsonb(NEW) - 'retain_until') IS DISTINCT FROM (to_jsonb(OLD) - 'retain_until') THEN
    RAISE EXCEPTION 'claim_fact: only the retention date may change';
  END IF;
  IF NEW.retain_until < OLD.retain_until THEN
    RAISE EXCEPTION 'claim_fact: the retention date can only move later';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS claim_fact_guard ON claim_fact;
CREATE TRIGGER claim_fact_guard BEFORE UPDATE OR DELETE ON claim_fact FOR EACH ROW EXECUTE FUNCTION claim_fact_guard();

ALTER TABLE claim_fact            ENABLE ROW LEVEL SECURITY;
ALTER TABLE collision_rule_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_flag             ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_flag_event       ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_fact            FORCE ROW LEVEL SECURITY;
ALTER TABLE collision_rule_config FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_flag             FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_flag_event       FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS claim_fact_scope ON claim_fact;
CREATE POLICY claim_fact_scope ON claim_fact
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS collision_rule_config_scope ON collision_rule_config;
CREATE POLICY collision_rule_config_scope ON collision_rule_config
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS lead_flag_scope ON lead_flag;
CREATE POLICY lead_flag_scope ON lead_flag
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS lead_flag_event_scope ON lead_flag_event;
CREATE POLICY lead_flag_event_scope ON lead_flag_event
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
