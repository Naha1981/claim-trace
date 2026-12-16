-- Network rule m: the same funeral parlour invoice on more than one claim (Phase 2 F-18).
--
-- The invoice number is a party (kind 'invoice') in claim_party, joined only within one parlour,
-- so no new table and no new column. This only widens the allowed rule letters on lead_flag.
-- Additive: existing leads (a to h, j, k, l) all still pass. Safe to run more than once.

ALTER TABLE lead_flag DROP CONSTRAINT IF EXISTS lead_flag_rule_check;
ALTER TABLE lead_flag ADD CONSTRAINT lead_flag_rule_check CHECK (rule ~ '^[a-hj-m]$');
