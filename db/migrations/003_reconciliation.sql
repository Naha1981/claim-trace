-- Intake snapshot and outcome reconciliation (append-only, hash-chained).
-- Each tenant has one chain. A record is never updated or deleted: a human
-- check or an outcome is a new record that points at the claim it belongs to.
-- Hashes follow the Evidence Vault rule (computeChainHash), so the vault's own
-- verifier checks this chain.

CREATE TABLE IF NOT EXISTS recon_events (
  tenant_id       text        NOT NULL,
  seq             integer     NOT NULL CHECK (seq >= 1),
  event_id        text        NOT NULL UNIQUE,
  claim_ref       text        NOT NULL,
  kind            text        NOT NULL CHECK (kind IN ('intake_captured', 'field_reviewed', 'assessment_opened', 'outcome_recorded')),
  label           text        NOT NULL CHECK (label IN ('uploaded', 'demo')),
  actor_id        text        NOT NULL,
  actor_role      text        NOT NULL,
  evidence_tag    text        NOT NULL,
  title           text        NOT NULL,
  content         text        NOT NULL,
  sha256_content  text        NOT NULL,
  prev_chain_hash text        NOT NULL,
  chain_hash      text        NOT NULL,
  created_at      text        NOT NULL,
  stored_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq)
);

-- The first intake snapshot of a claim is the frozen one; one outcome per claim.
CREATE UNIQUE INDEX IF NOT EXISTS recon_events_one_intake ON recon_events (tenant_id, claim_ref) WHERE kind = 'intake_captured';
CREATE UNIQUE INDEX IF NOT EXISTS recon_events_one_outcome ON recon_events (tenant_id, claim_ref) WHERE kind = 'outcome_recorded';
CREATE INDEX IF NOT EXISTS recon_events_claim ON recon_events (tenant_id, claim_ref, seq);

CREATE OR REPLACE FUNCTION recon_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'recon_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS recon_events_no_update ON recon_events;
CREATE TRIGGER recon_events_no_update BEFORE UPDATE OR DELETE ON recon_events
  FOR EACH ROW EXECUTE FUNCTION recon_events_append_only();

DROP TRIGGER IF EXISTS recon_events_no_truncate ON recon_events;
CREATE TRIGGER recon_events_no_truncate BEFORE TRUNCATE ON recon_events
  FOR EACH STATEMENT EXECUTE FUNCTION recon_events_append_only();

-- Personal values: the claimant's ID number or name, the beneficiary's name
-- and the bank account (and the reason typed when one of them is changed).
-- They never go into recon_events. The sealed record holds only value_ref, a
-- sha256 over a random per-value salt and the value. The value and its salt
-- live here, are read only by the roles allowed to see them, and are erased
-- once retain_until passes. Erasing nulls both, so the ref can no longer be
-- linked to anyone; the hash chain is untouched and stays valid.
CREATE TABLE IF NOT EXISTS recon_personal_values (
  tenant_id    text        NOT NULL,
  value_ref    text        NOT NULL CHECK (value_ref LIKE 'pv\_%'),
  claim_ref    text        NOT NULL,
  field        text        NOT NULL CHECK (field IN ('claimant_identity', 'beneficiary', 'bank_details')),
  part         text        NOT NULL CHECK (part IN ('value', 'reason')),
  value        text,
  salt         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   text        NOT NULL,
  retain_until timestamptz NOT NULL,
  erased_at    timestamptz,
  erase_reason text,
  PRIMARY KEY (tenant_id, value_ref),
  CHECK ((erased_at IS NULL AND value IS NOT NULL AND salt IS NOT NULL)
      OR (erased_at IS NOT NULL AND value IS NULL AND salt IS NULL))
);
CREATE INDEX IF NOT EXISTS recon_personal_values_claim ON recon_personal_values (tenant_id, claim_ref);
CREATE INDEX IF NOT EXISTS recon_personal_values_due ON recon_personal_values (retain_until) WHERE erased_at IS NULL;
REVOKE ALL ON recon_personal_values FROM PUBLIC;

-- A personal value is never rewritten or deleted. The only changes allowed are
-- a later retention date, or erasure (value and salt set to null, once).
CREATE OR REPLACE FUNCTION recon_personal_values_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'recon_personal_values rows are erased, never deleted';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.value_ref IS DISTINCT FROM OLD.value_ref
     OR NEW.claim_ref IS DISTINCT FROM OLD.claim_ref OR NEW.field IS DISTINCT FROM OLD.field OR NEW.part IS DISTINCT FROM OLD.part
     OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'recon_personal_values: only the retention date or erasure may change';
  END IF;
  IF OLD.erased_at IS NOT NULL THEN
    RAISE EXCEPTION 'recon_personal_values: an erased value stays erased';
  END IF;
  IF NEW.erased_at IS NULL AND (NEW.value IS DISTINCT FROM OLD.value OR NEW.salt IS DISTINCT FROM OLD.salt) THEN
    RAISE EXCEPTION 'recon_personal_values: a value is never rewritten';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS recon_personal_values_guard ON recon_personal_values;
CREATE TRIGGER recon_personal_values_guard BEFORE UPDATE OR DELETE ON recon_personal_values
  FOR EACH ROW EXECUTE FUNCTION recon_personal_values_guard();

-- One row per intake field, for queries. Read straight from the sealed records;
-- a personal field has an empty value and a value_ref.
DROP VIEW IF EXISTS recon_intake_fields;
CREATE VIEW recon_intake_fields AS
SELECT e.tenant_id, e.claim_ref, e.event_id, e.created_at AS captured_at,
       f->>'field' AS field, f->>'value' AS value, f->>'value_ref' AS value_ref, f->>'source' AS source,
       (f->>'confidence')::int AS confidence, f->>'confidence_basis' AS confidence_basis
FROM recon_events e, jsonb_array_elements((e.content::jsonb)->'payload'->'fields') AS f
WHERE e.kind = 'intake_captured';

-- One row per human check.
DROP VIEW IF EXISTS recon_field_reviews;
CREATE VIEW recon_field_reviews AS
SELECT e.tenant_id, e.claim_ref, e.event_id, e.created_at AS reviewed_at, e.actor_id, e.actor_role,
       (e.content::jsonb)->'payload'->>'field' AS field,
       (e.content::jsonb)->'payload'->>'action' AS action,
       (e.content::jsonb)->'payload'->>'reason' AS reason,
       (e.content::jsonb)->'payload'->>'reason_ref' AS reason_ref
FROM recon_events e
WHERE e.kind = 'field_reviewed';
