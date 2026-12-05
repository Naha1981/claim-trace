# ADR-004 — Dedicated insurer database and independent data plane

- **Status:** PROPOSED_AWAITING_REVIEW; no infrastructure/schema/configuration implemented.
- **Date:** 2026-11-29 UTC.
- **Depends on:** [ADR-003](ADR-003-production-modular-monolith.md), [Prompt 7 threat model](../delivery/THREAT_MODEL.md), [privacy source/owner decisions](../delivery/PRIVACY_LEGAL_QUESTIONS.md).
- **Approvals:** architecture/security/platform, each insurer data/Information Officer/operations owner, Finance and procurement/legal; actual named acceptance **TBD**.

## Proposed decision and rationale

For **UMA** and **Liberty**, recommend independent application/configuration and worker deployments, **dedicated PostgreSQL database services/projects** (not just schema names), encrypted object stores, KMS/key policy, secret stores, durable queues/outboxes, backups, logs, network and service identities. Each actual resource ID/region/provider is null/unverified in the architecture register. No provisioning or spend authorised by this ADR.

Prefer separately administered accounts/projects/service credentials and backup/restore roles where practical, with explicit audited break-glass rather than a shared runtime superuser. A provider may share underlying infrastructure; do not claim physical hardware isolation without evidence. Shared code/images/deployment templates are versioned and reproducible; never share data, signing/encryption/provider credentials, customer queues or restore buckets. Resource names/tenant headers are not isolation proof.

Dedicated databases reduce accidental cross-client query, policy, noisy-neighbour and per-client restore blast radius for the first two insurers. They do **not** remove subject/portfolio/purpose/approval controls or make insider/root compromise harmless. Every tenant-owned table still requires explicit ownership and audit metadata, immutable scoped IDs, composite ownership references/constraints and tested database enforcement in addition to application checks. Database access must fail closed if identity/tenant context or required persistence is unavailable; no synthetic/file/memory fallback for live authority.

## Dedicated versus shared database with RLS

| Concern | Dedicated database/service per insurer | Shared database with RLS |
|---|---|---|
| Cross-insurer query mistake | Credential/database boundary reduces ordinary query blast radius; still test ownership/RLS and privileged operations | Correct policies/context/roles must hold for every query, view, function, join, worker, export and migration; one bypass can expose both |
| Operations/patches | More independent patch/monitor/deploy/backup work; templates and staged upgrades reduce drift | Fewer base services but larger coordinated change blast radius and policy/context complexity |
| Restore/deletion/holds | Independent encrypted snapshot/object/audit/queue/key-consistency and client restore drills easier to delimit | Per-client restore/erasure/hold and key separation without exposing/rolling back another client require substantially more design/testing |
| Capacity | Per-client scaling/quotas/cost visibility; idle baseline cost per insurer | Can amortise capacity, but noisy neighbour, resource scheduling and cost attribution still need isolation |
| Cost | Likely higher duplicated base resource/operations cost | Potential shared-compute savings offset by policy/restore/testing/support complexity; no saving quantified here |
| Key/identity/support | Separate secrets and privileges can bound routine compromise; independent break-glass/DR review | Shared admin/root/database/log/backup surfaces remain a larger correlated risk even with app RLS |
| Initial recommendation | **Safer practical starting point for these two insurer workloads**, subject to review | **Not authorised**; new ADR and accepted evidence required before any shared mode |

No invented monthly prices, hardware sizing, free-tier production assurance, cloud location or throughput claims. Obtain actual regional/provider quotes and representative synthetic CPU/memory/storage/query/IO/egress/load/retention/restore measurements. Define insurer-accepted availability, latency, RPO/RTO and support obligations before capacity selection. Do not choose microservices/shared tenancy merely to call the product enterprise-scale.

## Database/ownership rules for every future tenant-owned table

- Explicit insurer ownership, case/object/portfolio and purpose-authority references where applicable; actor/create/update/version/config/source/correction/retention metadata. Sensitive identifiers are not general primary keys.
- Composite ownership keys/references prevent cross-insurer joins/foreign keys; schema/migration roles are separated from runtime roles. Runtime role cannot bypass ownership policy, alter grants/policies or become superuser. Consider enforced/forced row policies appropriate to DB roles; verify actual behaviour, not only the presence of a policy statement.
- Request/job connection context comes from authenticated scoped authority, not a caller-supplied `tenant_id` or inherited pooled session. Set/reset context transactionally; missing/stale context, pool reuse, functions/views and maintenance roles must be covered by negative tests.
- Parameterise values and allowlist identifiers. Canonical command/state/receipt/outbox events commit together; durable event/receipt identity and reversal rules are separate from HTTP retry keys. No transaction can book money across competing ledgers or lose approval provenance.
- Integer minor units and decimal-safe rates/costs with currency; no implicit floating-ZAR migration or silent sample fee/booking-factor adoption. Full schema/ERD/index design is Prompt 9 after review, not a schema migration in this outcome.

## Boundaries beyond the database

Independent encrypted originals/derived/export areas with object-level grants; keys and secret material are **not** ordinary data-directory files copied into every backup. Verify actual hashes/manifests on read/export/restore, consistent DB/object/audit/outbox versions and accepted deletion/hold/restriction/restore suppression. Stop the inherited whole-directory mirror from being assumed live DR; TLS certificate trust, hash verification and key/WAL/state coverage require remediation before target use. Preserve old sources/fixtures; do not delete data now.

Queue/worker identities, logs, model endpoints, connector credentials, browser profiles and transient scratch follow the same independent boundaries. No claim content, personal hashes, model prompts, report or source-row identifiers in shared NahaLabs metadata. Management plane cannot query an insurer DB, decrypt evidence or impersonate a reviewer. Minimise non-PII entitlement/health/version records; outage must not broaden permissions.

## Residency/transfer and current topology caveat

Preserve ADR-001's South-African-region product design intent, **not** a claim of deployed geography or a legal opinion. Validate actual compute, database, storage, inference, DNS/TLS/CDN/cache, logs, backups, support/remote access and subprocessors for each plane. Information Officer/legal must review applicable processing/transfer requirements and executed operator contracts. Primary-region labels do not settle all processing locations.

Historical public-domain routing records conflict with supplied source descriptions; reconcile source repository, origin, front door, served build and approved rollback before any release. No existing domain, Cloudflare/Railway/Render endpoint or cloud credential was queried/changed in this outcome. Region/transfer values stay null until evidenced and approved.

## Implementation, migration and future scale gate

All [migration stages](../delivery/target-architecture.json) are unexecuted and unapproved. Architecture review precedes schema/contracts, synthetic provisioning, legacy shadow reconciliation, feature/report/court acceptance, authorised retrospective evaluation and separately approved live cutover/pilot. Each stage needs immutable backup/source evidence, entry/exit checks, single-writer and rollback/in-flight reconciliation; do not dual-write competing financial systems casually.

Future shared mode or service split requires measured workload/cost/operational evidence, a new ADR and **database-enforced** tenant isolation/role/pool/worker/export/restore tests plus independent insurer risk/contract acceptance. Frontend filtering or shared query clauses alone are never sufficient. Dedicated mode remains the recommendation until that evidence and authority exist.
