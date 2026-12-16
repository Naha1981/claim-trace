-- Network rule m: the same funeral parlour invoice on more than one claim (Phase 2 F-18).
--
-- The invoice number is a party (kind 'invoice') in claim_party, joined only within one parlour,
-- so no new table and no new column. This only widens the allowed rule letters on lead_flag.
-- Additive: existing leads (a to h, j, k, l) all still pass. Safe to run more than once.

-- Runs on every start: it only replaces a check that does not yet allow m, and never narrows one.
-- A later rule letter must follow the same pattern (see 010).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'lead_flag'::regclass AND conname = 'lead_flag_rule_check'
                 AND pg_get_constraintdef(oid) ~ 'a-hj-m') THEN
    ALTER TABLE lead_flag DROP CONSTRAINT IF EXISTS lead_flag_rule_check;
    ALTER TABLE lead_flag ADD CONSTRAINT lead_flag_rule_check CHECK (rule ~ '^[a-hj-m]$');
  END IF;
END
$$;
