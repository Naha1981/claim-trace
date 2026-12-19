-- Which claims ClaimTrace itself created as sample data.
--
-- The sample book is cleared by this flag, never by the claim reference: a real
-- claim whose reference happens to start SAMPLE- must survive the click.
-- Additive and safe to run twice; existing rows read as false, which is true.
ALTER TABLE claims_preview ADD COLUMN IF NOT EXISTS sample_book boolean NOT NULL DEFAULT false;
