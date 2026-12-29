-- Consent Assurance & Geospatial Verification (CA-GEO-01).
-- The exact residential reference point is private policy data. The API bootstrap
-- must expose only whether a reference exists, never the coordinates themselves.
ALTER TABLE consent_policies
  ADD COLUMN IF NOT EXISTS assured_address_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_source TEXT,
  ADD COLUMN IF NOT EXISTS assured_address_verified_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'consent_address_latitude_range'
      AND conrelid = 'consent_policies'::regclass
  ) THEN
    ALTER TABLE consent_policies
      ADD CONSTRAINT consent_address_latitude_range
      CHECK (assured_address_latitude IS NULL OR assured_address_latitude BETWEEN -90 AND 90);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'consent_address_longitude_range'
      AND conrelid = 'consent_policies'::regclass
  ) THEN
    ALTER TABLE consent_policies
      ADD CONSTRAINT consent_address_longitude_range
      CHECK (assured_address_longitude IS NULL OR assured_address_longitude BETWEEN -180 AND 180);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'consent_address_accuracy_nonnegative'
      AND conrelid = 'consent_policies'::regclass
  ) THEN
    ALTER TABLE consent_policies
      ADD CONSTRAINT consent_address_accuracy_nonnegative
      CHECK (assured_address_accuracy_m IS NULL OR assured_address_accuracy_m >= 0);
  END IF;
END $$;
