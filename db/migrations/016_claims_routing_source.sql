-- The columns an insurer's own file carried that the routing rules read
-- (product, cause of death, bank account, phone, beneficiary, the dates,
-- informant, doctor, documents). Kept beside the claim so an imported claim is
-- assessed on its own row, on every host, and not only in memory.
--
-- Additive and safe to run twice. No column is dropped or renamed and no row is
-- rewritten: an existing claim reads as having carried nothing, which is true.
ALTER TABLE claims_preview ADD COLUMN IF NOT EXISTS routing_source jsonb;
