-- Consent Assurance & Geospatial Verification (CA-GEO-01).
-- The exact residential reference point is private policy data. The API bootstrap
-- must expose only whether a reference exists, never the coordinates themselves.
ALTER TABLE consent_policies
  ADD COLUMN IF NOT EXISTS assured_residential_address TEXT,
  ADD COLUMN IF NOT EXISTS assured_address_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS assured_address_source TEXT,
  ADD COLUMN IF NOT EXISTS assured_address_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consent_location_last_latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS consent_location_last_longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS consent_location_last_accuracy_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS consent_location_last_status TEXT,
  ADD COLUMN IF NOT EXISTS consent_location_last_distance_m DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS consent_location_last_captured_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consent_location_last_photo_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS consent_location_last_evidence_id TEXT;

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

-- Device capture fields are internal-only and redacted from the public state payload.
