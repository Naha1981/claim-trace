-- Phase 2.1: every sealed evidence record carries how its case_ref binds to
-- this workspace ('claim' — a claim in the workspace book, 'policy' — a
-- consent policy, 'synthetic' — explicitly authorised synthetic test
-- evidence; see server/evidenceClaimBinding.ts). Rows sealed before this
-- column existed keep NULL and stay legacy: they verify under the original
-- chain-hash canonical form, are never backfilled or rehashed, and are
-- classified from the workspace books on read.
--
-- Migrations run on every start, so this file must be a no-op once applied:
-- the column uses IF NOT EXISTS and the CHECK constraint is added only when
-- missing. Dropping and re-adding the constraint on every boot (the earlier
-- form) took a write lock on evidence_items and forced a table scan on each
-- restart; as the sealed-evidence table grows that is startup latency and
-- lock contention for no benefit.
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS binding_kind TEXT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'evidence_items_binding_kind_check'
      AND conrelid = 'evidence_items'::regclass
      AND contype = 'c'
  ) THEN
    ALTER TABLE evidence_items ADD CONSTRAINT evidence_items_binding_kind_check
      CHECK (binding_kind IS NULL OR binding_kind IN ('claim', 'policy', 'synthetic'));
  END IF;
END $$;
