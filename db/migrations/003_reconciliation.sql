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

-- One row per intake field, for queries. Read straight from the sealed records.
CREATE OR REPLACE VIEW recon_intake_fields AS
SELECT e.tenant_id, e.claim_ref, e.event_id, e.created_at AS captured_at,
       f->>'field' AS field, f->>'value' AS value, f->>'source' AS source,
       (f->>'confidence')::int AS confidence, f->>'confidence_basis' AS confidence_basis
FROM recon_events e, jsonb_array_elements((e.content::jsonb)->'payload'->'fields') AS f
WHERE e.kind = 'intake_captured';

-- One row per human check.
CREATE OR REPLACE VIEW recon_field_reviews AS
SELECT e.tenant_id, e.claim_ref, e.event_id, e.created_at AS reviewed_at, e.actor_id, e.actor_role,
       (e.content::jsonb)->'payload'->>'field' AS field,
       (e.content::jsonb)->'payload'->>'action' AS action,
       (e.content::jsonb)->'payload'->>'reason' AS reason
FROM recon_events e
WHERE e.kind = 'field_reviewed';
