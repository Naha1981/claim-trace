# ClaimTrace Phase 3 — Entity resolution engine foundation

## Why this exists

The fraud-network roadmap has party cards and collision rules, but the Phase 3
entity-resolution/review queue is not yet connected to the product. SYNINT
demonstrates useful investigation patterns: make candidate links explainable,
show evidence that supports and contradicts a proposed link, and keep the human
review decision separate from the machine-generated candidate.

This ClaimTrace implementation is a clean-room TypeScript design for the
existing Node/PostgreSQL architecture. It does not import SYNINT source code.

## What this increment implements

- A pure, server-side candidate builder for one focus claim against other
  claims in the same insurer workspace.
- Exact or near-normalised-name comparison for person parties only.
- Candidate-level provenance references: party ID, claim reference, role and
  capture timestamp.
- Contradiction visibility when both records contain distinct checksum-valid
  South African ID numbers.
- Data-quality notes when an ID check digit/format has failed.
- Stable, tenant-scoped candidate IDs and bounded inputs.
- Explicit human-review requirement. No identity confirmation, merge, claim
  decision, payment change, notification or external search is performed.
- Names are compared in memory and never copied to candidate output.

## Deliberate exclusions

Phone numbers, email addresses, bank accounts, addresses, household links,
devices, providers and document hashes are not person-identity evidence in this
engine. They remain separate relationship/collision signals. Two relatives
can share contact details or a bank account without being the same person.

A name similarity value is a string-retrieval measure, **not** a probability of
identity, a fraud score or a calibrated risk score. The default 0.74 threshold
is an initial candidate-retrieval setting only; it must be evaluated against
insurer-approved historical examples (including common-name and spelling
variation false positives) before any production workflow relies on it.

Two different checksum-valid ID numbers create a visible contradiction. The
engine does not silently decide which source is correct. The candidate remains
a human-review item with a contradiction state.

## Current boundary

This increment supplies the tested matching engine only. It is not yet mounted
as an API, a persisted review queue, a graph view or an automated worker.
Those need a separate migration, tenant-scoped append-only review-decision
history, role checks, retention/erasure rules, reviewer UI, and insurer
acceptance. The existing production paths remain unchanged until those pieces
are reviewed and integrated.

## Tests

The new entity-resolution test file covers exact names, spelling variations,
different valid IDs, invalid ID data, same-party/same-claim exclusions,
contact-point exclusions, tenant isolation, bounded batches and stable IDs.
