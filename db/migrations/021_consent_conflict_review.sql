-- Consent facts that disagree between rows of a file, or between a later file
-- and the record on file, are held for a person's decision on the policy
-- itself. While the conflict is open the disputed fact columns stay NULL
-- (unknown) -- never one side's value silently kept. The review block carries
-- both records side by side, the disputed fields, and the recorded decision
-- (which facts stand, who decided, when, and why), so it travels with the
-- policy through reloads and re-imports.
ALTER TABLE consent_policies ADD COLUMN IF NOT EXISTS conflict_review JSONB;
