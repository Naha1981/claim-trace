# ClaimTrace domain glossary — Prompt 5 candidate

**Prepared 2026-11-29 UTC.** Source snapshot `f13f9bf534d2d4dce7a6a2d2bb2a155ef358cf0b`. Read with [requirements](PRODUCT_REQUIREMENTS.md), [structured acceptance contract](insurer-requirements.json) and [verification/open gaps](PROMPT5-VERIFICATION.md). This distinguishes **observed code** from **target requirements**; it is not a legal opinion, source-system mapping, approved policy wording or insurer signoff.

## 1. Identity and relationship terms

| Term | Meaning and boundary |
|---|---|
| Insurer / responsible-party context | The exact authorised legal entity and processing role, separately confirmed for UMA and Liberty. A UI label or tenant header is not an entity or lawful-authority determination. |
| Tenant / portfolio | Software data/access scope; a portfolio is not permission to move records between insurers. Proposed isolated customer planes require independent deployments, keys, storage, queues, credentials, identities and backups. |
| Claim | An asserted benefit request linked to policy, insured/event, claimants, beneficiaries, documents and payment history. A claim ID is not a unique payment transaction. |
| Policy / cover / benefit | Source policy record and versioned contract/cover/benefit obligations. Active/lapsed/cancelled/paid-up/in-force meanings, waiting/grace/exclusions/limits and effective dates must come from each insurer's authorised rulebook; none is invented here. |
| Insured / life assured / deceased | Person whose covered event is asserted. Recorded death date, certificate and corroborating groups do not themselves authorise death verification or a benefit decision. |
| Policyholder / proposer / premium payer | Contract holder, initiating proposer and funding party, respectively; may be different people. Preserve separately sourced roles, authority and effective dates. |
| Claimant / representative | Party asserting the claim or acting under evidenced representation authority. May be different from insured, payer and beneficiary. A logged-in account does not alone prove entitlement/representation. |
| Beneficiary | Intended/authorised recipient under the applicable policy/decision; nomination and entitlement must be reviewed. A shared bank/contact or relationship is not proof of duplicate payment or wrongdoing. |
| Agent / provider / funeral parlour / doctor | Originator, service or evidence-source context. Shared providers/documents/concentrations create review questions with innocent explanations, not guilt. |
| Canonical identity / alias | Stable, insurer-scoped identity linking source references, imports and correction history without silently merging different parties or transactions. Cross-insurer matching/training is excluded. |
| Source reference versus token | Original source-system identifier versus derived/pseudonymised correlation value. Tokens/hashes can still be sensitive/linkable; neither establishes truth or permits broader use. |

## 2. State namespaces — do not collapse them

| Namespace | Observed tokens/source | Interpretation and required limits |
|---|---|---|
| Historical source claim state | `paid`, `rejected`, `pending` in `src/lib/engine/sixMonthReview.ts` | Import/review representation, not a complete insurer status dictionary. Actual mappings/history TBD independently. |
| Historical review state | `Awaiting human decision`, `Decided` in `sixMonthReview.ts` | A sample human decision record exists or is absent; not authenticated insurer approval. |
| Investigation outcome | `confirmed_fraud`, `possible_fraud_open`, `administrative_error`, `duplicate_payment`, `policy_administration_error`, `recoverable_overpayment`, `unsubstantiated` in `sixMonthReview.ts` | Legacy labels. Model/rule output must not adjudicate fraud; require named human authority/evidence and preserve the benign/error/unknown alternatives. |
| Review action | `accept`, `reject`, `escalate` in `sixMonthReview.ts` | Human review disposition in that surface; `reject` is not automatic application of an insurer claim repudiation. |
| Workspace claim state | Initial `received`; handler paths set `under_review`, `on_hold`, `approved`, `declined` in `server/workspaceApi.ts` | Interface is an open `string`, not an exhaustive transition enum. An approved record is not a settled payment. P5-G05 tracks unified state/amount/linkage/replay gaps. |
| Policy state | No common insurer-approved UMA/Liberty policy-state mapping | Preserve source status and history, policy/version/effective dates. Candidate concepts such as active/lapsed/cancelled are not approved tokens or inferred entitlement. |
| Document clock | `waiting_documents`, `running`, `paused`, `overdue` paths in `workspaceApi.ts` / `server/pprClock.ts` | Operational completeness/timer state. Required-doc completion can start a clock; statutory applicability and deadlines require compliance/insurer confirmation, not just a passing timer test. |
| Duplicate lead | `open`, `resolved` in `workspaceApi.ts` | Resolution is reviewed evidence disposition, not proof of recovered value. Same-person multi-policy claims can be legitimate. |
| Adverse action | `proposed`, `active`, `rejected`, `reversed` in `workspaceApi.ts` | Proposal leaves claim unchanged; different user approval may apply a hold/decline/reduction. Expiry, allowed enums, transitions and full reversal semantics need further enforcement review. |
| Appeal | `received`, `upheld`, `overturned` in `workspaceApi.ts` | Original action approver cannot decide their own appeal on the tested path. Overturn marks action reversed; current code restores `on_hold` to `under_review`, **not every declined/reduced state or amount**. No automatic payment. |
| Recovery case | `open`, `investigating`, `pending_approval`, `pursuing`, `closed_recovered`, `closed_written_off` in `server/recoveryApi.ts` | Operational sample states, not a proven legal or accounting state machine. Closing by reason does not itself prove recovery or complete write-off controls. |
| Recovery route/action | Routes `internal_review`, `demand_letter`, `civil_claim`, `compensation_order`, `criminal_referral`, `write_off`; action `pending_approval`, `approved`, `rejected` in `recoveryApi.ts` | A route is a reviewed proposal, not legal advice, filing, dispatch or entitlement. No external contact is dispatched here. |
| Receipt reconciliation | `pending`, `cleared` in `recoveryApi.ts` | Recorded API state. Clearing is currently requested locally, not verified by a real bank connector; caller-supplied `matched_by` can be recorded. Do not treat this alone as independently authenticated bank proof. |
| Savings entry | `proposed`, `confirmed`, `reversed` in `server/savingsLedger.ts` | Financial recognition in this separate sample surface; Finance confirmation route differs from direct helper calls. No entry destruction on reversal. |
| Monthly savings statement | `open`, `frozen` in `savingsLedger.ts` | Snapshot/hash state; a frozen statement is not an issued invoice, received cash or insurer accounting acceptance. |
| Notification/payment instruction | `send_disabled: true` in `workspaceApi.ts`; `instructed_not_dispatched` payment status | Draft/instruction, not claimant contact or funds movement. Approval records must not imply external dispatch. |

### Target transition contracts versus tested current behaviour

- **Claim creation:** received plus required-document completeness; no automatic approved/paid amount. Synthetic regression covers missing required documents only.
- **Adverse reduction:** propose → independent approve/reject; proposal does not change claim. Same-user approval rejected; reviewed reduction can set approved amount, but not paid amount. This is tested, not a comprehensive permission/state validator.
- **Held-claim appeal:** received appeal → independent uphold/overturn; overturn reverses action and returns on-hold claim to review, not payment. This path is tested. Claim/action/claimant linkage and all other reversal/closed/repeated decision paths require explicit negative acceptance (P5-G05).
- **Instruction:** unapproved claim rejects payment instruction; amount over approved ceiling rejects; accepted record remains undispatched with paid amount unchanged. Positive-integer/finite/negative/beneficiary linkage and repeated-instruction controls need separate tests/hardening; do not infer them from the covered happy path.
- **Money event replay:** human decision before event; pending-only prevention; paid-only recovery initiation; initiated principal ≤ claim amount, cash ≤ initiated, bank ≤ cash. Valid amount/reference/recorder checks and same-event-ID retry guard exist. This is not authenticated Finance maker-checker or receipt-identity deduplication (P5-G01/G03).
- **Correction/reversal target:** append correction with prior-event and original-payment/receipt allocation links; revise balances and costs without erasing originals or issuing new money. Unified cross-surface implementation and insurer policy remain open.

## 3. Death evidence and evidence strength

`src/lib/engine/deathCorroboration.ts` uses independent labelled groups **medical, mortuary, police, community, financial, telecom** and returns `corroborated`, `partially_corroborated`, `data_gap` or `conflicts_for_human_review`. Repeated documents from one group do not create a second independent group. Multiple labels can still be correlated sources: independence must be evidenced, not merely asserted by an uploader.

A shared certificate hash, doctor signature, mortuary, another death claim or post-death activity creates human work with innocent explanations. A family member may use an account after death; a legitimate provider may serve many claims. `never_a_verdict: true` is an engine boundary, **not** proof that every UI/export/API elsewhere is safe or that death was verified externally. Unknown remains a data gap; absence of conflict is not proof of truth.

Evidence classes in `src/lib/engine/types.ts` / `vault.ts` and snake-case workspace API values:

| Vault class | Workspace API class | Meaning |
|---|---|---|
| Verified Fact | `verified_fact` | A specific sourced proposition reviewed within stated limits; not blanket authenticity or legal approval of a document/person. |
| Documented Allegation | `documented_allegation` | Someone's sourced assertion, not established truth. |
| Inference | `inference` | Reasoned interpretation with inputs, limitations and alternatives. |
| Hypothesis | `hypothesis` | A lead to test, not a conclusion or adverse decision. |
| Unknown | `unknown` | Missing/unverified or unresolved information; do not render as false, safe or zero. |

Preserve original evidence bytes, original hash, capture source/time, extraction model/version/location and separate correction history. Vault hash chains and originals-store integrity help detect byte/history change; they do not establish lawful collection, authenticity, evidentiary admissibility or independent audit certification.

## 4. Consent, approval and audit records

**Consent record** is evidence of an explicit scoped permission where applicable, with subject/representative, purpose, source, notice, time/expiry/withdrawal and reviewer. **Other processing authority** must be separately recorded and confirmed by the responsible party/privacy/legal owner; consent is not assumed to be the only or correct basis. `consent.ts` checks structural role/contact/document gaps without age-based scoring; neither a passing check nor a `consent_id` authorises all processing or cover changes.

**Approval** is a specific actor-bound decision over a named action, amount/component, evidence version, purpose/portfolio scope, time and delegation/limit. Forensics confirmation, Finance recognition, legal pursuit approval, claim decision, appeal decision and release approval are different objects. Two booleans, free-text names or demo headers cannot establish two independent authorised people. Never accept caller-supplied identity as authority in live mode.

**Audit event** records what changed, who under which authority/scope, when, why and against which evidence/configuration version. Examples emitted in `workspaceApi.ts` include `claim.created`, `claim.clock_started`, `claim.decision.approved`, `claim.decision_proposed.reduce`, `adverse_action.approved`, `claim.decision_applied.reduce`, `appeal.overturned`, `claim.payment_instructed`. Recovery audit entries include sequence, previous hash and hash, but in-memory events are not a durable tamper-proof regulatory record. A receipt/hash is not permission to disclose its data.

**Idempotency** prevents retrying a command from creating duplicate effects; it must bind identity, insurer/object scope, route and request semantics. **Economic deduplication** prevents the same payment/loss/receipt being recognised again under different commands/IDs/imports/findings; it is a separate required control (P5-G01). Audit/export/replay/restore must preserve both without cross-tenant response leakage.

## 5. Financial terms and formulas

The definitions below are **target recognition requirements**, not a representation that all current stores enforce them. Keep currency/period, unknown amounts, principal/cost/interest components and status explicit. Do not aggregate currencies or invent FX rates. “Approved”, “received” and “reconciled” must each have their own evidence and actor-bound status.

### F-01 — suspected anomaly

For each canonical payment/claim instruction i, S_i is the reviewed union of candidate affected principal, counted once despite overlapping findings. Total S = sum(S_i) only over comparable known amounts; unknown exposure remains null and separately counted, never fabricated as zero.

**Recognition boundary:** Lead/exposure only; never realised value.

**Required evidence:** Source row/transaction reference and original-file hash; Rule version, hypotheses, overlap review and innocent explanations.

**Existing related surfaces (not full implementation):** `src/lib/engine/leakageEngine.ts`, `src/lib/engine/sixMonthReview.ts`.

### F-02 — confirmed error

C = sum of independently reviewed incorrect/duplicate principal allocations on unique loss transactions; each allocation is capped by evidenced paid amount less the amount lawfully due under the authorised policy/claim determination. A duplicate must link the original and duplicate payments, not two findings.

**Recognition boundary:** Verified error is not a legal finding of fraud, a demand, a receipt or a fee basis.

**Required evidence:** Original payment and correct entitlement comparison; Named reviewer decision, affected principal and correction/reversal links.

**Existing related surfaces (not full implementation):** `src/lib/engine/sixMonthReview.ts`, `src/lib/engine/claimLedger.ts`.

### F-03 — potentially recoverable

P = sum(min(outstanding verified error principal_i, reviewed potentially accessible attributable principal_i)); record estimation basis, uncertainty and missing valuations separately. Do not silently infer enforceability or use the full claim as recoverable.

**Recognition boundary:** Estimate; not money received and not authority to pursue.

**Required evidence:** Reviewed exposure/principal allocation; Dated asset/repayment assessment with limits and benign alternatives.

**Existing related surfaces (not full implementation):** `src/lib/engine/triage.ts`, `server/recoveryApi.ts`.

### F-04 — legally approved

L = sum of non-overlapping outstanding principal allocations expressly approved for recovery by the authorised insurer/legal reviewers; retain jurisdiction, authority, scope and effective dates. Interest/cost awards, if authorised, are separate components, not silently added to principal.

**Recognition boundary:** Approval/entitlement assessment only; no cash recognition.

**Required evidence:** Named legal/insurer authority and scope; Versioned approved principal schedule and legal basis for review.

**Existing related surfaces (not full implementation):** `server/recoveryApi.ts`, `src/lib/engine/legalPack.ts`.

### F-05 — demanded

D = sum of unique actually issued authorised demands allocated to approved outstanding principal, net of withdrawals/corrections. Reprints/reminders are not additional demands. A draft, queued action or template contributes zero to issued-demand value.

**Recognition boundary:** Operational/legal stage, not recovered cash; this build sends no demands.

**Required evidence:** Approved demand and immutable issued-version reference; Authorised issuance evidence; absent here.

**Existing related surfaces (not full implementation):** `server/recoveryApi.ts`, `server/enterpriseOperations.ts`.

### F-06 — amount received

R = sum of unique evidenced inbound receipt allocations against the relevant recovery principal, net of receipt reversals/refunds. Pending proposals, promises, bank-match suggestions and duplicate uploads are excluded. Receipt can remain unreconciled.

**Recognition boundary:** Cash receipt recorded, not yet bank-reconciled recovery or fee entitlement.

**Required evidence:** Receipt/settlement reference, received timestamp and currency; Allocation to original loss and reversal linkage.

**Existing related surfaces (not full implementation):** `server/recoveryApi.ts`, `src/lib/engine/claimLedger.ts`.

### F-07 — bank reconciled

B = sum of unique cleared receipt allocations independently matched to bank transaction evidence, net of reversals/refunds. For each principal chain, 0 <= B_i <= R_i; reconcile any exceptions separately. B is gross reconciled principal; expenses belong in the cost register.

**Recognition boundary:** Realised gross recovery principal, not a judgment, gross staged throughput or automatically an invoice.

**Required evidence:** Original bank transaction, receipt link and match proof; Independent Finance reviewer receipt and reconciliation status.

**Existing related surfaces (not full implementation):** `server/recoveryApi.ts`, `src/lib/engine/ledger.ts`, `src/lib/engine/claimLedger.ts`.

### F-08 — prevented payment

V = sum of independently verified incremental disbursements actually avoided before payment, limited to the attributable previously payable amount and net of later releases/corrections. Existing-control detections have zero incremental attribution. A temporary hold or unreviewed flag alone is not final prevented value.

**Recognition boundary:** Separate pre-payment branch; never claim prevented and recovered value for the same rand.

**Required evidence:** Before-payment timing and actual avoided-payment outcome; Insurer-agreed counterfactual/attribution and Forensics plus Finance approval.

**Existing related surfaces (not full implementation):** `src/lib/engine/ledger.ts`, `src/lib/engine/claimLedger.ts`.

### F-09 — net realised benefit

N = V + B - K, where K is unique actual attributable incurred fees/costs under the agreed accounting/contract basis, excluding any cost already netted from B. N may be negative. If K or attribution is unknown, report gross verified components with net status incomplete, not an invented net.

**Recognition boundary:** No summing suspected/confirmed/potential/legal/demanded/received/reconciled stages; no estimated futile spend in this cash/net headline.

**Required evidence:** Complete cost/fee register with no duplicate allocations; Explicit gross-versus-net basis, period and source components.

**Existing related surfaces (not full implementation):** `src/lib/engine/ledger.ts`, `src/lib/engine/claimLedger.ts`, `src/lib/engine/ledgerStages.ts`.

### F-10 — double count control

Use one immutable canonical loss/payment identity per insurer data plane with source-system identity, currency, original transaction and correction lineage; aliases/portfolios/uploads must resolve to it. Deduplicate event retries separately, enforce unique inbound receipt allocations and cap stage allocations by evidenced principal. Never add lifecycle snapshots as new money.

**Recognition boundary:** Required cross-surface control; existing helpers do not fully implement it (P5-G01).

**Required evidence:** Approved payment/receipt identity and alias workbook; Overlap allocations, idempotency receipts and append-only correction tests.

**Existing related surfaces (not full implementation):** `src/lib/engine/claimLedger.ts`, `src/lib/engine/ledger.ts`, `server/savingsLedger.ts`.

## 6. Existing arithmetic compatibility — not agreed insurer pricing

| Existing surface | Observed calculation | Do not infer |
|---|---|---|
| Core `ledger.ts` cash | Live + bank reconciled + both signoff flags → `max(0, amount_at_stake - legal_costs)` | This is net of recorded legal costs, not gross bank principal or proof of real bank matching. Current clamp must not be reused as a target net-benefit formula that hides losses. |
| Core protection | Human confirmation, prior flag and dual signoff, no existing-control attribution; backtest value remains separate | A sample flag proves an actually avoided final payment; a policy cancellation booking equals full claim prevention. Unauthorised booking factor 0.10 is an observed assumption only. |
| Core summary / Rand found | Can include estimated futile spend avoided in a combined metric; sums qualifying entries | That combined metric equals the target realised-cash/net-benefit headline or deduplicates economic transactions. |
| Claim replay `claimLedger.ts` | `creditable_zar = prevented_zar + bank_reconciled_zar`; `gross_recorded_zar` adds all four lifecycle stages for explanation only | The gross stage sum is savings; claim-level caps/event-ID dedupe establish payment/receipt identity; evidence/recorder strings establish independent signoff. |
| `insurerKpis` | Replay gross credit less review cost; can return negative; absent/nonpositive review cost returns null | Known actual zero cost is universally represented or all costs/fees are covered. |
| Versioned `savingsLedger.ts` | A: 100% credit, 15% fee on credit; B: 50% credit then 7.5% fee on credit (=3.75% of gross), Decision D1 pending; C/D: zero credit/fee; protected: full credit, zero fee | A/B classes/rates are authorised UMA/Liberty terms, confirmed cash, tax treatment or contractual entitlement. |
| Document bridge `feeFromVerified` | Backtest/unverified lead counts zero; synthetic verified net cash plus a receipt reference can compute 15% sandbox fee | A free-text receipt and helper booleans establish bank/legal/Finance acceptance or a real invoice. |

All three money representations need a reviewed reconciliation/migration design before combining them. Preserve historical values and labels, show component provenance, and do not silently reprice entries or subtract the same costs twice (P5-G02). No current sample rate, factor, threshold or label substitutes for the separately authorised UMA and Liberty workbooks.
