# ClaimTrace: the finite path to full insurer shipment

**Single delivery tracker:** [GitHub issue #47](https://github.com/Naha1981/claim-trace/issues/47). Checkboxes represent real package acceptance, not completion of this planning change.

## Straight answer: when will it be finished?

**There is no defensible shipment date in the current evidence. This is not days of cosmetic cleanup.** The remaining work includes an unapproved production architecture/data/authority design, canonical persistence and migration, independent insurer planes, financial lifecycle controls, all-feature report/court release, and operational/per-insurer acceptance. The recent browser-save and CSV fixes are useful corrections, not evidence that those major packages are complete.

The engineering approach must change: follow the seven packages below, not an indefinite stream of adjacent UI fixes. Side work goes ahead of the critical path only when it blocks a package scenario or fixes an urgent data-loss/security defect. No completion percentage or calendar date is inferred from passing tests or merged PRs.

**Current first blocker: SHIP-01. Next engineering outcome: a production command-authority/revocation and immutable historical approval contract, with synthetic counterexamples.** Existing typed-approval fixture checks are not command-time authority or an approved production design. No production schema implementation or migration starts by treating general “continue” as design approval.

A credible delivery forecast requires a reviewed scope/transaction design, decomposed implementation estimates, actual reviewer availability and known per-insurer environment/data/processing dependencies. They are not recorded yet. Once those are established, forecast the engineering work separately from approval waits, deployment windows and pilot observation time; do not promise dates on other people's behalf.

## Required outcome — unchanged

Full existing 34-capability scope; all stages; pre-payment prevention and already-paid recovery; manager and investigator reports; case-specific counsel-reviewed court package; independent insurer data planes; six-month historical review followed by a six-month live pilot; maps hardened last. **No unagreed MVP, dummy-only replacement, held-feature waiver or silent substitution.** Demand from more than ten interested insurers is accepted; no further demand/payment proof is requested.

The ability to run the historical review and later live pilot must be delivered. The future six-month pilot's measured outcomes cannot already exist at software shipment. Historical acceptance precedes separate live-pilot authorisation. Rights, privacy, Finance, legal and insurer release decisions remain real approvals, not agent-generated signatures.

## Seven delivery packages

| Order | Package / engineering finish line | Acceptance dependency |
|---|---|---|
| **SHIP-01** | Close command-specific authority/revocation, immutable approval versions, transaction ownership, financial lifecycle and report-release contracts; resolve the open ADR/model review changes. | Actual architecture/security, claims, Finance, privacy, insurer operations and counsel/evidence dispositions. Agent prepares proposals/tests; cannot impersonate reviewers. |
| **SHIP-02** | Implement approved canonical repositories, migrations, transactions/outbox/jobs and original-evidence storage; migrate/reconcile legacy stores; independent per-insurer identity/roles/keys/storage/queues/backups; prove isolation, concurrency, restart and recovery on disposable PostgreSQL. | SHIP-01; DB02–DB09 and DB12 evidence, not a successful mirror connection or mocked transaction. |
| **SHIP-03** | Complete source-to-investigator capabilities: intake/document/Docling, evidence/annotation, entity/graph/telecom, voice/Whisper/media/video, constrained agents/browser/portal/connectors, privacy/appeals and full navigation/compatibility. | Accepted canonical authority/storage; cleared source/model/native/provider dependencies and feature-specific integration/negative/innocent-control evidence. Required unavailable features still block shipment. |
| **SHIP-04** | Complete prevention/recovery/Finance: unique principal and receipt identity, partial settlements, refunds/reversals, net outstanding, reconciliation and exact authorised money-stage transitions across surfaces. | SHIP-01/02; independent Finance/recoveries review and actual source/bank scenario reconciliation. |
| **SHIP-05** | Deliver the integrated all-34-feature manager report, investigator dossier and court-package pipeline: original/custody/contradiction/disclosure/financial links, immutable snapshots, actual review/signature/release and correction/supersession. | SHIP-03/04; DB10 and actual integrity/Finance/counsel review. A draft worksheet or caller-supplied feature checklist does not finish this package. |
| **SHIP-06** | Prove operations/security/rights/per-insurer acceptance: reproducible native/browser/model builds, MFA/access/revocation, worker/egress/file safety, encrypted independent restore, retention/holds/privacy/incident drills, measured capacity and tested handover/rollback. | Integrated product; DB11, the 13 common insurer acceptance criteria and applicable rights/security/Finance/privacy reviews. Repeat for every intended insurer, not only the two placeholder profiles. |
| **SHIP-07** | Maps-last hardening; full release rehearsal with exact build/configuration/artifacts and rollback; controlled authorised deployment/historical entry, followed by separately authorised live-pilot entry. | SHIP-06, actual maps acceptance and exact per-insurer/environment/purpose/release approvals. No gate bypass or surprise production promotion. |

Dependency path: **01 → 02 → (03 and 04) → 05 → 06 → 07**. Rights/provenance/build preparation, insurer mapping/role/purpose/operational collection and synthetic scenario/negative/restore test design can run in parallel. Bounded synthetic feature work can continue when it does not require the held production schema. The dependency order is not a claim that all preparation must run serially or that each package is equally sized.

Detailed tasks, accountable functions, exit criteria, DB gate assignments and all 34 primary capability assignments are in [the structured backlog](shipment-critical-path.json). Every capability also contributes through SHIP-05; primary assignment does not limit its other dependencies. The intentionally retired workforce route requires its agreed compatibility behavior, not a new duplicate workspace. n8n's licence hold and Whisper's exact integration/rights remain explicit decisions, not silently removed features.

## What was checked now, and what was not

Baseline commit: `402ea43a9960ea0fd448993f75c8185f910717de` (merged PR46).

- Read the current shipment, architecture, persistence, canonical-design and insurer-requirements records and the latest production approval/money review dispositions.
- Checked that **all 130 unique source files referenced by the existing 34-feature inventory exist** at this baseline and captured their byte hashes. The annotation workspace now has a concrete current source pointer, `src/components/EvidenceAnnotator.tsx`, rather than only its historical unverified package/route pointers.
- Assigned each of the 34 capabilities exactly one primary completion package and the all-feature report package. Assigned all 12 DB gates without dropping one.
- Confirmed `server/releasePolicy.ts` still refuses non-synthetic mode. `server/workspaceApi.ts` still describes sample/in-memory workspace semantics. ADR003 and the latest production-design review still explicitly withhold production implementation approval.
- Did **not** rerun an end-to-end functional audit of all 34 capabilities, change their historical classifications into current completion scores, execute PostgreSQL acceptance, inspect private insurer systems, verify deployment/restore, or grant any approval. Source existence/byte identity is not functional completion. Recent PR evidence remains scoped to its actual tests.

The authoritative readiness declarations remain in [shipment readiness](shipment-readiness.json), not this planning document. They still record zero accepted production DB gates; that is **not** a claim that no code exists or that the product is 0% implemented. No readiness/approval flag or feature acceptance was changed to create an optimistic delivery story.

## One consolidated external-decision handoff

Engineering needs decisions from accountable functions, **not routine owner code review**:

1. **Architecture/security/platform:** review the exact production command/data/plane contracts and ADR003/004/005; assign actual reviewers and record remaining changes or implementation authority.
2. **Claims/investigation and Finance:** validate source/state/identity and refund/reversal/recognition/approval policies and acceptance examples. No source or sample amount grants payment authority.
3. **Information Officer/privacy and each insurer's operations owner:** approve the exact data/purpose/roles/portfolios/environment, retention/restore obligations and historical/live-pilot entry conditions. Do not send secrets or real claims in chat.
4. **Counsel/evidence and provenance reviewers:** resolve actual inherited/model/native/runner rights and case/forum disclosure/signature requirements. Do not invent approvals for held components.

Named reviewers and their availability are not recorded in the current plan. Those waits cannot responsibly be converted into an agent-promised date. The owner's report that Render is fixed is acknowledged; it does not independently establish the deployed SHA, all-feature readiness, insurer isolation or restore acceptance. No storage/sign-in secret changes are requested.

## Delivery reporting from here

Each update should state **which SHIP package advanced, which exit criterion became evidenced, and the next blocking dependency**. Distinguish proposed, implemented, executed, independently reviewed and accepted. A maintenance/support handover must be demonstrated through runbooks and drills; no maintenance-free guarantee.

This planning correction does not ship the product. It makes the remaining work finite and visible and stops treating isolated polish as the default critical path. The next implementation turn should start with SHIP-01's command-authority and immutable-approval contract, unless an urgent blocker intervenes.
