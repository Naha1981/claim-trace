-- Mutable identity profile controls only. Migration 013 and audit rows are untouched.
ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS erased_at timestamptz;
-- Operator-managed legal holds: the application has no route to release one.
ALTER TABLE identity_users ADD COLUMN IF NOT EXISTS profile_hold boolean NOT NULL DEFAULT false;
ALTER TABLE identity_tenants ADD COLUMN IF NOT EXISTS profile_hold boolean NOT NULL DEFAULT false;
