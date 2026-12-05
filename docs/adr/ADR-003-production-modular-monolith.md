# ADR-003 — Full-product modular monolith with isolated workers

- **Status:** PROPOSED_AWAITING_REVIEW; not approved or implemented.
- **Date:** 2026-11-29 UTC.
- **Source:** parent `4ab307d83e3a4a491da0b2271a724b7059ba3bd3`; fixed branch `arena/d4ca1e25-claim-trace`.
- **Reviewers required:** architecture/security/platform, claims/investigation, Finance, Information Officer/compliance, insurer operations and legal/evidence owners. Named approvals: **TBD**.
- **Implementation gate:** do not refactor modules, provision infrastructure, migrate data or release from this proposal. General continuation/full-product intent is not approval of an unseen ADR or exact live-data environment.

## Context

The owner requires the full insurer claims-stage product, **not an MVP**, including prevention review and already-paid recovery, every feature contributing to manager/investigator reporting, and a court-submission package. The intended assessment is six months of paid claims, followed by a six-month live pilot. Missing features, sample-only integrations, held components, unverified financial recognition or security/privacy controls are shipment blockers, not future pilot development.

Current source combines `server.ts` routes, a core store with optional PostgreSQL/local JSON, versioned APIs, SQLite jobs/drafts, independent in-memory/persisted collections, filesystem originals/media and optional file mirroring. These are not already the target architecture or one canonical insurer system of record. Multiple money/state/identity surfaces need reconciliation, not a cosmetic module rename. Source schemas/comments claiming insurer readiness or evidentiary compliance are not independent acceptance.

## Proposed decision

Use **one modular monolith codebase/API per insurer**, with explicit module ownership and separately deployable, bounded background workers where processing demands it. Twelve logical modules and all 34 capability mappings are defined in [target architecture](../delivery/target-architecture.json). Shared versioned code/artifacts are allowed; customer data, operational identities, secrets, queues, keys and backups are not shared.

- Modules: identity/purpose/portfolio; intake/extraction; claims/policy/parties/decisions; evidence/custody/annotations; rules/graph/media leads; investigation/representations/recovery; canonical money/Finance; manager/investigator/court reports; privacy/retention/rights/incidents; constrained agents/tools/connectors; audit/operations/release/restore; accessible workspace/voice/navigation.
- One module owns each invariant, command and repository interface. Cross-module changes use versioned in-process commands and transactional events/outbox; no direct mutation of another module's map/table. Reporting uses authorised immutable projections/snapshots, not ad-hoc joins across unscoped stores.
- Canonical relational transactions own material claims/approval/payment/receipt/audit state. Original binary evidence remains separately sealed in per-insurer encrypted object storage with transactional metadata/manifests, correction links and scoped access. Target schema/ERD is a later reviewed Prompt 9 design, not implemented here.
- Per-insurer durable job/outbox/lease state can start in the same PostgreSQL service with dedicated schemas/roles/ownership and bounded workers. Do not introduce Redis/message brokers/microservices without measured need and an accepted operational/licence/security case. Queue commands still need explicit insurer/actor/purpose/portfolio/task/source/config/approval scope and reauthorisation before result commit.
- Heavy parsers, media/OCR/ASR, model/tool/browser and report/render jobs execute outside the API process in separate **non-root OS/container sandboxes**, with job scratch mounts, read-only dependencies, minimal input/output grants and default-deny egress. A worker thread alone is not isolation. Target limits remain reviewed proposals in the threat model; tune with representative synthetic workloads, never truncate silently.
- Approved model/provider and connector egress pass through constrained per-insurer gateways. Untrusted documents/outputs cannot grant tools, URLs, credentials or consequential authority. No cross-insurer claims training/linking; no default external-provider fallback.
- All scores and generated narratives are leads/drafts. Independent scoped human review remains mandatory before consequential actions or financial recognition; models do not decide claims, file documents, send demands, change beneficiaries or move money.
- The optional NahaLabs management plane handles only allowlisted non-PII entitlement/provisioning/health/version metadata. No claim/case/source IDs, personal hashes, evidence, free-text payloads, reports or query/impersonation credentials.

## Alternatives and trade-offs

| Option | Benefit | Cost/risk | Decision candidate |
|---|---|---|---|
| Keep current mixed stores as live authority | Few immediate code changes | Conflicting financial/state semantics, variable durability, fallback and audit/restore gaps | Not acceptable as production source of truth; preserve/reconcile, do not silently delete |
| Modular monolith + bounded workers | One transaction/command model, simpler change/release/operations and reproducible report snapshot; workers isolate heavy/untrusted workloads | Requires real boundaries, canonical migrations, independent worker policy and deployment tests | **Recommended full-product foundation**, not reduced feature scope |
| Many independent microservices now | Potential independent scaling/teams | Distributed approvals/events/transactions, reconciliation, keys/egress, failure modes and support burden without measured justification | Not authorised; reconsider only for observed scaling/ownership requirements |

Full-stack completeness is about delivered behaviour/evidence/operations, not service count. Splitting processes does not prove safety; keeping modules together does not permit shared insurer resources.

## Acceptance before implementation/cutover

1. Review ADR-003/004/005, all 34 feature/report mappings, control boundaries and legal/court requirements; record actual owners and decisions.
2. Approve canonical model, ID/payment/receipt dedup/state/authority rules and source-to-target reconciliation before migrations. Preserve history, original bytes and all licences; never reprice or manufacture approvals during migration.
3. Prove independent planes, DB ownership and object/purpose/portfolio policy, job isolation/egress, durable idempotency, verified restore and immutable report/evidence snapshots with synthetic negative tests.
4. Demonstrate complete day-one product/report/operations package at representative volumes; close P4–P7 holds and all feature runtime/rights dependencies, including final map hardening. No demo/sample pass equals insurer acceptance.
5. Obtain exact insurer/environment/purpose/release approvals before real historic data; separate live-pilot approval after historical acceptance. No migration, deployment or DNS command authorised here.

## Consequences, review and rollback

Expect per-insurer operational cost and deliberate consolidation/reconciliation work. No provider/region, paid service, SLO, capacity, RPO/RTO, cost or completion date is invented. Measure/quote and obtain acceptance. See [migration stages](../delivery/TARGET_ARCHITECTURE.md); all unexecuted. Existing routes/history/sample fixtures remain until controlled compatibility acceptance. ADR withdrawal changes proposal only; later implemented rollback must quiesce/reconcile writes, outbox, approvals, money/evidence and exports, not restore stale snapshots over active state.
