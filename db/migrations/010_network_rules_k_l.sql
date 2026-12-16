-- Fraud network rules k and l (synthetic until a pilot agreement).
--
-- k: a lawyer whose claims mostly come with one funeral parlour and doctor.
--    The lawyer is a party (kind 'lawyer') in claim_party, so no new table.
-- l: a doctor certifying many deaths of people who lived in another province.
--    Needs the province where the death happened, kept beside the home province.
--
-- Safe to run more than once.

ALTER TABLE claim_fact ADD COLUMN IF NOT EXISTS death_province text NOT NULL DEFAULT '';
ALTER TABLE claim_fact DROP CONSTRAINT IF EXISTS claim_fact_death_province_len;
ALTER TABLE claim_fact ADD CONSTRAINT claim_fact_death_province_len CHECK (length(death_province) <= 80);

-- Leads may now come from rules a to h, j, k and l (there is no rule i).
-- This file runs on every start, before later files. It only ever WIDENS the allowed letters:
-- once a later migration allows more (014 adds m), re-adding this narrower check would fail on
-- the stored m leads and switch the network rules off (found in Phase 2 retest, 16 Dec 2026).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'lead_flag'::regclass AND conname = 'lead_flag_rule_check'
                 AND pg_get_constraintdef(oid) ~ 'a-hj') THEN
    ALTER TABLE lead_flag DROP CONSTRAINT IF EXISTS lead_flag_rule_check;
    ALTER TABLE lead_flag ADD CONSTRAINT lead_flag_rule_check CHECK (rule ~ '^[a-hjkl]$');
  END IF;
END
$$;
