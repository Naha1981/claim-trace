-- Additive only: retain legacy v1 seals without rewriting evidence history.
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS seal_version INTEGER;
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS attachment_meta JSONB;
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS original_stored BOOLEAN NOT NULL DEFAULT FALSE;
