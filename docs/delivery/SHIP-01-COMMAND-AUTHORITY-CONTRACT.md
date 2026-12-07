# SHIP-01: command authority and immutable approval-history contract

**Disposition: PROPOSED / CHANGES REQUIRED / NOT APPROVED.**

Package: [SHIP-01 / shipment tracker #47](https://github.com/Naha1981/claim-trace/issues/47). This advances the first two engineering design tasks in the [shipment path](SHIPMENT-CRITICAL-PATH.md); it does not complete SHIP-01 or authorise production implementation. No named independent architecture/security, Finance, privacy, insurer or counsel approval is recorded.

## 1. Problem this contract addresses

The existing canonical approval checker binds a typed target's current metadata. It does not define a production command boundary, distinguish internal report review from external release, consult current identity/grants/revocation at commit, or reconstruct immutable historical authority after mutable projections change.

This proposal separates:

1. **Approved intent:** exact command, actor, insurer/claim/portfolio/purpose, object/version, snapshot, amount/currency and policy revision.
2. **Approved history:** exact original command, target snapshot and authority-view bytes preserved under versioned serialization; old records are never regenerated from new rows.
3. **Current commit decision:** current authenticated actor, active MFA subjects, current exact grants/issuer/policy, target version/digest and effective revocations, read at the committing transaction's authority decision point.
4. **Committed receipt:** an immutable transaction receipt for an actual completed mutation, which is not the same thing as a previously approved intent or a preflight result.

A historical approval can remain an intact historical record while no longer authorising a **new** mutation. Verifying old bytes neither restores revoked rights nor retroactively deletes a previously committed action. Corrections and reversals require new reviewed commands and linked receipts.

## 2. Trust boundary — normative proposed runtime requirements

The production API must accept only the requested business intent and idempotency identity. It must **not** accept a caller-supplied authority view, authenticated actor, MFA result, policy revision, issuer, delegation/grants, revocation list, history head, trusted clock, target version projection or fabricated approval receipt as authoritative.

The server must derive identity/session/MFA from the accepted identity integration; resolve the intended insurer/object/portfolio/purpose under approved policy; load current subject/grant/issuer/revocation and canonical object state through the same scoped transaction; and obtain the authority decision time from the approved server/database clock policy. No demo role/header, model output or body label becomes authority. Independent maker/checker applies to the exact command, not merely to two unequal strings.

The issuing authority is pinned to the insurer's approved control configuration and grant-issuance workflow. Its identity, keys, subject mapping, permitted grant scope, creation/revocation authority and audit policy require actual architecture/security/insurer review. A stored `issuer_id` alone is not proof. This prototype models **direct exact-scope execute/approve grants only**. Wildcards, role inheritance, transitive delegation and cross-insurer grants have no implicit fallback; a broader production role/delegation policy still needs an approved derivation contract and negative tests.

## 3. Exact command registry and binding

The proposed registry has separate intents even where the target is the same:

| Command | Typed target | Positive minor-unit amount/currency required |
|---|---|---|
| `record_review_decision` | `review_decisions` | No |
| `activate_adverse_action` | `adverse_actions` | No |
| `clear_reconciliation` | `reconciliations` | Yes |
| `recognise_financial_value` | `financial_recognitions` | Yes |
| `approve_recovery_demand` | `recovery_demands` | Yes |
| `issue_recovery_demand` | `recovery_demands` | Yes |
| `review_report_artifact` | `report_artifacts` | No |
| `release_report_artifact` | `report_artifacts` | No |

This is a command-design catalogue, not implementation of adverse actions, external demands, reports or release. Payment, filing, claimant contact and unlisted commands are not enabled.

The versioned command digest binds command ID/kind, authenticated maker, all scope fields, expected object version, immutable snapshot digest, authority revision and exact amount/currency. Only the approval ID is excluded to avoid a circular digest. The archived full command still retains that approval ID and must equal the intended command exactly. A new command ID, command purpose, amount, object, claim, portfolio, snapshot or policy revision requires the appropriate new approval; an internal report-review approval cannot float to report release.

The checker needs its own current exact approve grant, the maker a current exact execute grant. Both grants must match issuer, insurer/claim/portfolio/purpose/target and command, be valid at approval and commit observations, and match the immutable approved grant bytes. A changed grant version cannot silently upgrade an old approval. Grant amount ceilings are **per-command caps only**, checked independently on maker and checker with integer-string/BIGINT arithmetic and exact currency equality. They are not a cumulative budget, allocation, FX or economic-principal validator.

Approval and grant windows are proposed as inclusive start/exclusive end. Revocation is effective at equality. The prototype uses canonical UTC timestamps with milliseconds, not coercive `Date.parse` formats; actual source timestamps remain separate. Production clock/linearisation semantics require review as described below.

## 4. Immutable historical representation

The offline domain separator/serializer version is `synthetic-command-authority-v1`, intentionally distinct from the existing `canonical-approval-snapshot-v1`. There is no implicit migration or digest backfill between them.

Proposed append-only record envelope: serializer version, per-insurer sequence, insurer ID, typed record kind/opaque ID, canonical payload, previous record hash and record hash. Records cover target snapshots, authority snapshots, approvals and revocations. IDs cannot overwrite existing same-kind IDs. One insurer/object-kind/object-ID/version cannot be reused for different snapshot bytes or scope. A newer projection must receive a new version; older snapshots remain available.

An approval preserves the full approved command, referenced immutable target snapshot and authority snapshot, maker/checker, decision, validity interval and exact grant digests. The authority snapshot preserves the then-observed policy revision, issuer, subjects and complete grant records. Old command/grant/target bytes therefore remain reconstructible after current mutable projections change. The target `facts` payload is generic in this prototype: production must bind the **complete independently specified canonical target and evidence/source/dependency projection**, not an arbitrary caller-selected subset. That adapter and its all-target completeness proof remain open.

Serialization sorts object keys, retains array order and exact strings, accepts safe integer JSON numbers only, and rejects undefined/functions/accessors/non-plain objects/non-finite/fractional numbers and unknown versions. Monetary amounts remain decimal integer strings within the proposed signed BIGINT boundary. No omitted-null normalisation or silent historical reserialization is introduced. Unknown versions hold new use; approved version readers must be retained for historic integrity checks.

A hash chain is **not** an immutable store, signature, custody proof or trustworthy head by itself. A writer able to replace all records and the supposedly trusted head can forge a self-consistent chain. Production requires reviewed append-only permissions/storage, independently protected head/checkpoint or signing policy, retention/restore and access controls. The prototype's `expected_history_head` is only a synthetic stand-in for that protected transaction read.

## 5. Proposed transaction and revocation ordering

After design approval, the canonical backend must implement and prove this ordering rather than import the offline evaluator as an authorisation service:

1. Authenticate the session, derive scope and start the approved scoped transaction. Acquire the per-insurer authority barrier and necessary policy/subject/grant/approval records under a reviewed deterministic lock order. Revocation/disable/policy writers must take conflicting locks through the same barrier; no side writer may bypass it.
2. Resolve the idempotency/command receipt under a unique insurer-command key. A verified prior committed receipt is an idempotent historical result, not permission to apply the mutation again. A different intent under the same key is a conflict. Reading/replaying the old result still needs current read authority. This receipt store/branch is a **production requirement, not implemented by this prototype**.
3. Lock/read the canonical target, source/evidence dependencies and financial allocation state in deterministic order. Compare expected versions and complete digests; retrieve immutable approved versions rather than regenerating them from current projections.
4. At the final authority decision point while locks are held, read the current trusted clock, policy revision, authenticated subject state, issuer/grants and all relevant effective revocations. Re-evaluate exact command binding, maker/checker, scope, validity, per-command caps and domain predicates. A preflight/cached permission is insufficient.
5. Atomically persist the domain mutation, immutable command receipt, audit/version links and outbox/job entry with their expected-version/uniqueness guards. Any failure aborts the transaction; no success response or externally visible instruction before commit acknowledgment. Worker execution is a distinct scoped action and must reauthorise before its own consequential commit/action.
6. On serialization/version/connection failure, never guess success or rerun an external action. Resolve the durable command receipt and reconcile the result first. Any approved retry must re-enter the whole authority/domain transaction. No automatic financial/contact/filing retry is implemented here.

The proposed linearisation policy is **authority at the final transaction decision point under the shared barrier**, not an impossible assertion that a user-space expiry check predicts the exact later physical fsync time. A revocation committed before a new command acquires the barrier must be observed; an already-linearised committing command may finish before the waiting revocation. Concurrent grant/revocation/target/receipt races require independent-connection PostgreSQL tests. If an insurer requires different cancellation/expiry semantics, that is an explicit policy/design change before implementation. The offline test's observed times and snapshots do not prove real locking, clock or race behaviour.

## 6. Executable proposal and what it proves

`scripts/command-authority-proposal.mjs` has no IO, runtime imports, database, network, real clock, signer, session integration or mutation side effect. It accepts only acknowledged fictional, non-authority scenarios. Its positive result is named **`PROPOSAL_SCENARIO_CONSISTENT`**, always with **`runtime_authorised: false`**. It returns a **receipt proposal**, not a committed receipt or permission. All inputs, including the alleged authenticated actor, clock, issuer, grants and protected head, remain caller-supplied synthetic stand-ins. A caller can fabricate an entire positive fixture; that is precisely why no positive output grants authority.

The counterexamples exercise command-purpose replay, scope/version/amount changes, independent maker/checker and enabled MFA metadata, direct grant/issuer/currency/cap bindings, expiry/revocation equality, commit-view revision changes, history tamper/truncation/reorder/reanchoring, immutable command/grant reconstruction, missing archives and unsupported serialization. Tests also preserve the distinction between valid old history and permission for a new action. No SQL, real authentication, effective bank/claim authority, actual signature, legally sufficient evidence, complete financial lifecycle or report/court release is proven.

## 7. SHIP-01 disposition and next blocking work

| SHIP-01 task | This increment | Still required before package acceptance |
|---|---|---|
| Command authority/revocation | Proposed exact command boundary, direct-grant/issuer/current-view checks and transaction/revocation ordering with synthetic counterexamples. | Actual role/delegation issuance/revocation policy, identity/MFA/issuer trust roots, all command/domain adapters and independent architecture/security/domain disposition. |
| Immutable approval history | Proposed versioned target/command/authority snapshots, append-chain integrity and preserved old bytes; unknown versions fail closed. | Approved canonical schema/storage/retention/head/signature/version-migration contract; complete target/evidence adapters and durable receipt/replay proof. |
| Financial lifecycle | Per-command exact amount/currency caps only. | Finance-approved aliases/refunds/reversals/net outstanding/allocation/currency/recognition and independent-connection transaction proof. |
| Trusted report/court release | Internal review and external release are different bound intents. | Trusted all-34 feature catalogue, complete case/disclosure/contradiction/financial readiness and actual counsel/deponent signatures/release. |
| Actual ADR/model review | Reviewable technical proposal prepared. | Named architecture/security/claims/Finance/privacy/insurer/counsel changes resolved and actual implementation-authority disposition. No approval is fabricated. |

**Next critical-path outcome:** resolve the complete financial lifecycle contract and the canonical target/authority-history storage/adapter design with the responsible reviewers; finish the trusted report-release contract before SHIP-01 can be accepted. Engineering can prepare/test these proposals without asking the owner for routine code review. It cannot supply other people's domain or legal decisions.

All existing 34-capability scope, historical/live-pilot stages, independent insurer planes, maps-last sequence and architecture/data-design/12 DB/rights/Finance/privacy/legal/live-data holds remain. No runtime/server/UI/financial engine/SQL/schema/migration/Render/configuration/storage-backend/sign-in secret or existing canonical checker/fixture change. This is critical-path design progress, **not product shipment or a delivery-date forecast**.

## Executed engineering checks

- **50 new synthetic contract controls**; combined current/previous canonical approval/money/model/shipment-path/readiness selection **107 pass**. No old-product red/green reproduction is claimed for this new design prototype. During review, a counterexample accidentally shared a nested history object and was corrected to clone its fixture; an initial typecheck diagnostic was stopped and the final full run was repeated after fixture typing and complete authority/command archival were addressed.
- Cross-layer selection: **722 pass / 0 fail / 0 skip**. Full diagnostic baseline `.cache/test-baseline-EEViME/summary.json`: **1,428 unit pass / 1 existing media skip / 0 fail; 211 component pass**. Synthetic acceptance, typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection pass. Strict provenance remains BLOCKED; overall baseline exit 2 is not release approval.
- No local product-browser, PostgreSQL, real grant/IdP/MFA/signature, bank/provider, deployed-plane or actual concurrency test in this increment. Existing configured CI, including synthetic Playwright, must pass on the exact proposed head before engineering merge; its result belongs on the PR, not in this precommit claim.
- [Structured evidence](ship-01-command-authority-evidence.json) pins the new inputs, unchanged runtime/design/release sources, commands and log/baseline identities. Existing application, canonical schema/generated SQL/fixtures, approval checker, release policy, readiness declarations, deployment and secrets remain unchanged. No new skip, gate waiver or package-completion checkbox.
