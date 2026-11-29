ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS attachment_meta jsonb;
ALTER TABLE evidence_items ADD COLUMN IF NOT EXISTS original_stored boolean NOT NULL DEFAULT false;
