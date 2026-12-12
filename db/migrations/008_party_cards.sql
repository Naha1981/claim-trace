-- Party cards (Fraud Network Investigation, Phase 1).
--
-- Every claim gets a card listing the people, providers and contact points on
-- it: deceased, claimant, beneficiary, doctor, funeral parlour, agent, bank
-- account, phone, e-mail and address. The same party on two claims is one row
-- in `party`, found by a keyed token, so later phases can see where claims
-- meet.
--
-- Rules carried in the schema:
-- * `role` and `kind` are plain text, checked in code (src/lib/engine/partyCards.ts),
--   so new roles (for example motor claims) need no schema change.
-- * A person is joined across claims only by ID number. Without an ID the
--   person is claim-local: names alone never merge two people (Phase 3 proposes
--   candidates for a human instead).
-- * Bank account digits are never stored here. A bank party holds only its token
--   and a last-four mask; the full number stays in recon_personal_values.
-- * Raw and normalised values and names are personal information. Each
--   claim_party row carries a retention date and is erased (values set to NULL)
--   when it passes; the token stays, so counts still work but the value can no
--   longer be read.
-- * Forced row-level security by tenant, like migration 004.
-- Safe to run on every start.

-- One random key per tenant for the tokens. Written once, never changed.
CREATE TABLE IF NOT EXISTS party_token_key (
  tenant_id   text        PRIMARY KEY,
  key         bytea       NOT NULL CHECK (octet_length(key) = 32),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS party (
  tenant_id   text        NOT NULL,
  party_id    text        NOT NULL CHECK (party_id LIKE 'pty\_%'),
  kind        text        NOT NULL CHECK (kind ~ '^[a-z][a-z_]{1,40}$'),
  token       text        NOT NULL CHECK (token ~ '^[0-9a-f]{64}$'),
  label       text        NOT NULL,              -- safe to show any reader: a mask, initials or an organisation name
  first_seen  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, party_id),
  UNIQUE (tenant_id, kind, token)
);

-- Where a party appears: one row per claim and role.
CREATE TABLE IF NOT EXISTS claim_party (
  tenant_id     text        NOT NULL,
  claim_ref     text        NOT NULL CHECK (length(claim_ref) BETWEEN 1 AND 120),
  role          text        NOT NULL CHECK (role ~ '^[a-z][a-z_]{1,40}$'),
  party_id      text        NOT NULL,
  raw_value        text,                         -- as given on the claim (NULL for bank accounts, and once erased)
  normalised       text,                         -- as read for matching (NULL for bank accounts, and once erased)
  name_raw         text,                         -- a person's name as given (NULL once erased)
  name_normalised  text,
  source        text        NOT NULL,            -- for example "upload claims-oct.csv, column phone"
  notes         text        NOT NULL DEFAULT '', -- what reading the value showed, for example "fails its check digit"
  captured_at   timestamptz NOT NULL DEFAULT now(),
  captured_by   text        NOT NULL,
  retain_until  timestamptz NOT NULL,
  erased_at     timestamptz,
  PRIMARY KEY (tenant_id, claim_ref, role, party_id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, party_id),
  CHECK (erased_at IS NULL OR (raw_value IS NULL AND normalised IS NULL AND name_raw IS NULL AND name_normalised IS NULL))
);
CREATE INDEX IF NOT EXISTS claim_party_by_party ON claim_party (tenant_id, party_id);
CREATE INDEX IF NOT EXISTS claim_party_due ON claim_party (retain_until) WHERE erased_at IS NULL;

-- Checks on a party, newest wins. Append-only: a new answer is a new row.
CREATE TABLE IF NOT EXISTS party_verification (
  tenant_id        text        NOT NULL,
  verification_id  text        NOT NULL CHECK (verification_id LIKE 'pvf\_%'),
  party_id         text        NOT NULL,
  claim_ref        text,
  check_name       text        NOT NULL CHECK (length(check_name) BETWEEN 2 AND 120),
  status           text        NOT NULL CHECK (status IN ('verified', 'unverified', 'failed')),
  source           text        NOT NULL CHECK (length(source) BETWEEN 2 AND 200),
  answer_received  text        NOT NULL CHECK (length(answer_received) BETWEEN 2 AND 1000),
  checked_at       timestamptz NOT NULL,
  checked_by       text        NOT NULL,
  checked_by_role  text        NOT NULL,
  cost_cents       integer     CHECK (cost_cents IS NULL OR cost_cents BETWEEN 0 AND 100000000),
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, verification_id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, party_id)
);
CREATE INDEX IF NOT EXISTS party_verification_by_party ON party_verification (tenant_id, party_id, checked_at DESC);

-- Who looked at a party card, and whether personal values were shown (POPIA).
CREATE TABLE IF NOT EXISTS party_view_log (
  tenant_id       text        NOT NULL,
  viewed_at       timestamptz NOT NULL DEFAULT now(),
  actor_id        text        NOT NULL,
  actor_role      text        NOT NULL,
  claim_ref       text        NOT NULL,
  personal_shown  boolean     NOT NULL
);
CREATE INDEX IF NOT EXISTS party_view_log_claim ON party_view_log (tenant_id, claim_ref, viewed_at);

-- Append-only guards. Values may only be erased (once); keys, tokens, checks
-- and the view log never change.
CREATE OR REPLACE FUNCTION party_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS party_token_key_no_change ON party_token_key;
CREATE TRIGGER party_token_key_no_change BEFORE UPDATE OR DELETE ON party_token_key FOR EACH ROW EXECUTE FUNCTION party_append_only();
DROP TRIGGER IF EXISTS party_no_change ON party;
CREATE TRIGGER party_no_change BEFORE UPDATE OR DELETE ON party FOR EACH ROW EXECUTE FUNCTION party_append_only();
DROP TRIGGER IF EXISTS party_verification_no_change ON party_verification;
CREATE TRIGGER party_verification_no_change BEFORE UPDATE OR DELETE ON party_verification FOR EACH ROW EXECUTE FUNCTION party_append_only();
DROP TRIGGER IF EXISTS party_view_log_no_change ON party_view_log;
CREATE TRIGGER party_view_log_no_change BEFORE UPDATE OR DELETE ON party_view_log FOR EACH ROW EXECUTE FUNCTION party_append_only();

CREATE OR REPLACE FUNCTION party_erase_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION '% rows are erased, never deleted', TG_TABLE_NAME;
  END IF;
  IF OLD.erased_at IS NOT NULL THEN
    RAISE EXCEPTION '%: an erased value stays erased', TG_TABLE_NAME;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['retain_until', 'erased_at', 'raw_value', 'normalised', 'name_raw', 'name_normalised'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['retain_until', 'erased_at', 'raw_value', 'normalised', 'name_raw', 'name_normalised']) THEN
    RAISE EXCEPTION '%: only the retention date or erasure may change', TG_TABLE_NAME;
  END IF;
  IF NEW.erased_at IS NULL AND (to_jsonb(NEW) - 'retain_until') IS DISTINCT FROM (to_jsonb(OLD) - 'retain_until') THEN
    RAISE EXCEPTION '%: only the retention date or erasure may change', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS claim_party_erase_only ON claim_party;
CREATE TRIGGER claim_party_erase_only BEFORE UPDATE OR DELETE ON claim_party FOR EACH ROW EXECUTE FUNCTION party_erase_only();

-- Row-level security: a request sees only its own tenant. The retention sweep
-- runs in service scope.
ALTER TABLE party_token_key    ENABLE ROW LEVEL SECURITY;
ALTER TABLE party              ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_party        ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_verification ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_view_log     ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_token_key    FORCE ROW LEVEL SECURITY;
ALTER TABLE party              FORCE ROW LEVEL SECURITY;
ALTER TABLE claim_party        FORCE ROW LEVEL SECURITY;
ALTER TABLE party_verification FORCE ROW LEVEL SECURITY;
ALTER TABLE party_view_log     FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS party_token_key_scope ON party_token_key;
CREATE POLICY party_token_key_scope ON party_token_key
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS party_scope ON party;
CREATE POLICY party_scope ON party
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS claim_party_scope ON claim_party;
CREATE POLICY claim_party_scope ON claim_party
  USING (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (current_setting('app.identity_scope', true) = 'service' OR tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS party_verification_scope ON party_verification;
CREATE POLICY party_verification_scope ON party_verification
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
DROP POLICY IF EXISTS party_view_log_scope ON party_view_log;
CREATE POLICY party_view_log_scope ON party_view_log
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
