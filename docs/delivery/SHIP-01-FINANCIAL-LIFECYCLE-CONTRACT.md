# SHIP-01 — financial lifecycle contract candidate

**Disposition: PROPOSED / CHANGES REQUIRED / NOT APPROVED.** This is an offline executable design contract, not a replacement for the current ledger, a canonical schema amendment, a production migration, Finance approval or authority to use customer data. SHIP-01 and SHIP-04 remain open. All existing release restrictions remain in force.

## 1. Boundary and demonstrated gap

The existing canonical fixture checker validates gross settled principal, per-original payment reversals, per-receipt allocations and cleared reconciliation references. It does **not** establish the complete net financial lifecycle. A local diagnostic against unchanged `scripts/canonical-schema.mjs` confirmed that adding a full reversal of the baseline payment, without correcting its existing loss/allocation/reconciliation, still returns no fixture validation errors. The healthy fixture passed; the deliberately new net-lifecycle expectation failed (1 pass, 1 fail). This is evidence of a missing requirement, not a regression in that checker's advertised coverage. It is **not** evidence that the running product has executed such a transaction.

`scripts/financial-lifecycle-proposal.mjs` models ordered fictional postings with strict shapes, exact integer-string minor units, explicit references and an all-or-nothing returned projection. Every result has `runtime_authorised:false`. A positive result says only `PROPOSAL_SCENARIO_CONSISTENT`. Caller-invented identities, bank evidence references and command receipt references can make an entirely fabricated scenario consistent. No authentication, source ingestion, permission, signature, durable journal, actual bank reconciliation, FX, wall clock, IO, database or concurrency enforcement exists here. Nothing imports this model into the runtime.

## 2. Posting vocabulary and scope

All postings carry a unique posting ID, insurer, claim, currency, positive amount, evidence reference and proposed command-receipt reference. References must resolve to an earlier posting of the required original kind in the same claim/currency. Insurer scope is fixed for the whole input. Corrections are new positive compensating postings, never negative edits, deletions, references to other correction postings or backdated rewrites of originals. Posting order, not an untrusted timestamp, defines the offline replay order.

| Posting | Meaning and bound |
| --- | --- |
| `payment_instruction` | Intent only; no settled cash, incorrect amount or recovery credit. |
| `settlement` | Actual outgoing principal in the fictional bank-identity view; shared identity principal cap. Partial settlements can share an identity within its cap. |
| `declare_loss` | Incorrect portion attributed to a specific settlement; active loss declarations collectively cannot exceed that settlement's current net principal. Does not create recovery credit. |
| `payment_compensation` | Confirmed incoming compensation against an original settlement; explicitly splits into correct-payment principal and named incorrect-loss reductions. Split must sum exactly to the compensation, never exceed original net principal or the specified components. |
| `receipt` | Incoming recovery cash attributed to a claim. Does not itself allocate, clear or recognise anything. Multiple receipt rows share the canonical incoming-principal cap. |
| `allocate_receipt` | Binds a receipt portion to one declared loss; collectively bounded by net receipt and active loss. |
| `reverse_allocation` | Reduces an original allocation; cannot strand active cleared reconciliation. |
| `reconcile` | Confirms an allocated portion against the exact incoming receipt identity and a bank-evidence reference; bounded by current net allocation. |
| `reverse_reconciliation` | Reduces an original reconciliation; cannot strand active recognised credit. |
| `recognise_recovery` | Separate reporting-credit decision, bounded by net cleared reconciliation. Never automatic on receipt, allocation, declaration, compensation or demand. |
| `reverse_recognition` | Reduces an original recognition without rewriting its historical amount. |
| `receipt_refund` | Confirmed outgoing compensation against an original receipt; bounded by net receipt and its remaining unapplied portion. |

Refund cancellation, failed/pending bank transfers and compensation-of-compensation are intentionally **not** inferred by this vocabulary. A later confirmed fresh transfer must have its own source transaction identity and follow the relevant reviewed lifecycle; ambiguous provider lineage is held upstream. Additional accounting journals, write-offs, interest, fees, recoverable expenses, FX, legal extinguishment and restatement policies require explicit Finance decisions, not arbitrary use of these kinds.

## 3. Canonical economic identity, aliases and source replay

Each identity is a fictional already-resolved bank transaction with insurer, kind, namespace (e.g. trusted provider plus account), provider reference, currency and principal. Resolution `held` blocks use. One direction-aware namespace/reference cannot be represented twice, including by different kinds. Thus the same incoming cash cannot be cloned into both a payment compensation and a recovery receipt; nor can two receipt IDs reset the incoming principal cap. Settlements and refunds are outgoing; receipts and payment compensations are incoming. Principal usage is aggregated across posting IDs **and claims**, not reset per row. Replayed source-event keys and duplicate posting/identity IDs fail closed.

The parser cannot discover aliases across fabricated namespaces or changed provider references. Production must establish identity from independently ingested provider/account/direction lineage, preserve corrections, quarantine ambiguous matches and make economic identity uniqueness durable. A caller-selected namespace is **not** a trust root. Partitioning a verified transaction across claims requires a reviewed attribution authority; arithmetic consistency here does not provide one. The identity kind is exclusively classified in this proposal; a genuinely mixed-purpose incoming transaction requires a reviewed canonical split-parent model before use, not cloning its full principal into two classes.

## 4. Projection and conservation rules

For each **claim and currency separately**, let:

- `S` = gross confirmed settlements; `P` = confirmed payment compensations; net settled principal is `S - P`.
- `L0` = gross declared incorrect principal; `LC` = explicitly attributed compensation of incorrect principal; active incorrect principal `L = L0 - LC`.
- `R` = receipts less confirmed refunds; `A` = allocations less allocation corrections.
- `B` = bank reconciliations less reconciliation corrections; `C` = recognised recoveries less recognition corrections.

The replay preserves `0 <= C <= B <= A <= L`, `A <= R`, and settlement-specific `L <= S - P`. The bounds apply to **each referenced original** as well as the totals; one original's spare balance cannot repair another's deficit. Gross history remains available. Independent excess cash is retained as unapplied cash, never hidden by clamping a negative balance.

| Projection field | Formula / intended interpretation |
| --- | --- |
| `net_settled_minor` | `S - P`; not the recovery result. |
| `active_incorrect_minor` | `L0 - LC`; incorrect loss principal before receipt clearance. |
| `net_receipts_minor` | `R`; cash retained, not automatically recovery credit. |
| `unapplied_receipts_minor` | `R - A`; may require refund/other disposition, not extra recovery. |
| `remaining_unallocated_loss_minor` | `L - A`; working allocation balance, not cleared outstanding. |
| `outstanding_after_cleared_receipts_minor` | `L - B`; proposed cash-cleared principal view, **not** an approved accounting/legal outstanding definition. |
| `recognised_recovery_minor` | `C`; reporting decision shown independently, not subtracted again from `L - B`. |

**Never report `P + B + C` as recovery or subtract both cleared cash and recognition from outstanding.** Compensation of incorrect principal removes that portion of the loss; it does not also mint recovery credit. A gross-recovery KPI that includes a form of compensation requires an explicitly approved non-overlapping definition. Currency totals must never be added across currencies or converted using an implicit FX assumption. Inputs are positive canonical decimal integer strings within signed BIGINT; aggregate arithmetic uses BigInt without Number rounding. Approved currency exponents/metadata and aggregate database column capacity remain production prerequisites.

Example: settlement/loss 10,000, receipt 6,000, allocation 4,000, cleared 3,000, recognised 2,000 gives active loss 10,000, unapplied cash 2,000, unallocated loss 6,000, cleared outstanding 7,000 and recognised recovery 2,000. The 2,000 recognition does not further reduce 7,000. All numbers here are fictional minor units.

## 5. Required correction order and atomicity

When a refund or payment compensation would invalidate supporting value, append the necessary corrections in dependency order:

1. Reverse only the affected recognised portion.
2. Reverse the affected reconciliation portion.
3. Reverse the affected allocation portion.
4. Post the confirmed receipt refund or explicitly split payment compensation.

Unaffected amounts remain in place. Unapplied receipt cash can be refunded without inventing recognition corrections. An unsupported partial correction fails closed; the proposal returns **no partial balances or digest** for any invalid batch and does not mutate the caller's input. This is local replay behavior, **not** proof of a database rollback or an enforced append-only ledger. Corrections require their own evidence and command authority; they cannot be treated as permission-free administrative edits.

Production must commit the authorised command, expected journal/head version, compensating postings, projections, immutable evidence/approval snapshots, audit and outbox atomically. Enforce durable source/idempotency/economic-identity uniqueness and replay the current balances under an approved serialization protocol. Payment compensation, allocation, refund, reconciliation and recognition writers sharing any principal must conflict; two independently valid preflight reads must not jointly overspend it. Use fresh post-barrier authority and balance reads and a trusted final-decision clock as required by the [authority contract](SHIP-01-COMMAND-AUTHORITY-CONTRACT.md), not a stale transaction-start snapshot. Event receipt references here are opaque strings, not verified command receipts or durable replay protection. A multi-posting correction batch may intentionally share one command receipt; production must bind that receipt to the complete ordered batch digest and dependencies.

A reconciliation that is later contradicted cannot just disappear from a released report. Retain the original posting, correction lineage, release-time financial snapshot, period/as-of policy and resulting revised artifact. Report correction/retraction and notification remain part of the report-release contract, not implemented here.

## 6. Evidence and remaining acceptance gates

Controls: `tests/ci-gates/financial-lifecycle-proposal.spec.ts`. Execution evidence and exact source/protected-file hashes: `ship-01-financial-lifecycle-evidence.json`. The original canonical checker and its fixtures remain unchanged. Diagnostic reproduction is described above; the old checker is not falsely presented as fixed. The isolated model rejects the analogous uncorrected full-compensation scenario.

Required before production implementation/acceptance:

- Actual Finance disposition of incorrect-payment classification, compensation versus recovery treatment, recognition threshold, cleared/accounting/legal outstanding terminology, refunds, overpayments, corrections across closed periods, loss reclassification, tax/fees/FX and multi-purpose transactions.
- Approved canonical schema, migration/repository/outbox design, trusted transaction identity/source adapters, currency metadata and command-to-posting/evidence bindings. No existing command is silently granted by this candidate.
- Immutable journal/approval storage and trusted head anchoring; per-original durable bounds, economic identity uniqueness and concurrency/deadlock/retry testing with independent database connections, failure injection and restore/replay proof.
- Trusted bank reconciliation evidence and actual insurer attribution authority; report/release snapshots and actual independent Finance/security/domain review.
- Complete SHIP-01 review dispositions and downstream SHIP-02/04/05/06/07 acceptance, without reclassifying any of the 34 capabilities, 12 DB gates, insurer planes, pilot outcomes or real-data release restrictions.

No actual Finance approval, production financial enforcement, customer-data use, bank integration, insurer acceptance, deployment verification or shipment completion is claimed by these synthetic controls.
