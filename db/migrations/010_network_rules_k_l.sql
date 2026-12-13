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
ALTER TABLE lead_flag DROP CONSTRAINT IF EXISTS lead_flag_rule_check;
ALTER TABLE lead_flag ADD CONSTRAINT lead_flag_rule_check CHECK (rule ~ '^[a-hjkl]$');
