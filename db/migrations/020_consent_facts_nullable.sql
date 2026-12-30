-- Consent facts may be UNKNOWN: a fact an insurer's file does not supply is
-- stored as NULL, never as an invented yes/no. Existing rows keep their
-- values; only the NOT NULL constraint is dropped. The claim amount kept at
-- import time is provenance only (import_claim_amount), never cover.
ALTER TABLE consent_policies ALTER COLUMN proposer_ne_assured DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN payer_ne_assured DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN cover_amount DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN accidental_multiplier DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN cover_increase_12m DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN unrelated_lives_same_payer DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN beneficiary_relationship DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN independent_contact_on_file DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN consent_record_exists DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN consent_via_independent_channel DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN preferred_language DROP NOT NULL;
ALTER TABLE consent_policies ALTER COLUMN duress_alert DROP NOT NULL;
ALTER TABLE consent_policies ADD COLUMN IF NOT EXISTS import_claim_amount NUMERIC(14,2);
