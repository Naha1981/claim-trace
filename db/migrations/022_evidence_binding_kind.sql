-- Phase 2.1: every sealed evidence record carries how its case_ref binds to
-- this workspace ('claim' — a claim in the workspace book, 'policy' — a
-- consent policy, 'synthetic' — explicitly authorised synthetic test
-- evidence; see server/evidenceClaimBinding.ts). Rows sealed before this
-- column existed keep NULL and stay legacy: they verify under the original
-- chain-hash canonical form, are never backfilled or rehashed, and are
-- classified from the workspace books on read.
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS binding_kind TEXT;
ALTER TABLE evidence_items DROP CONSTRAINT IF EXISTS evidence_items_binding_kind_check;
ALTER TABLE evidence_items ADD CONSTRAINT evidence_items_binding_kind_check
  CHECK (binding_kind IS NULL OR binding_kind IN ('claim', 'policy', 'synthetic'));
