# Prompt 5 — ClaimTrace product requirements and acceptance contract

**Requirements candidate for review, not insurer approval.** Prepared 2026-11-29 UTC against parent `f13f9bf534d2d4dce7a6a2d2bb2a155ef358cf0b` on `arena/d4ca1e25-claim-trace`. The owner asked to continue after the understood-but-blocked Prompt 4 baseline. This outcome is limited to requirements, definitions and regression/contract tests of existing deterministic logic. It does not introduce runtime functionality, clear baseline/rights holds, approve pricing or authorise live data.

Companions: [domain glossary](DOMAIN_GLOSSARY.md), [structured insurer requirements](insurer-requirements.json), [verification and open gaps](PROMPT5-VERIFICATION.md). The source programme remains unchanged. The supplied 5 December decision record's labels and reported approvals remain qualified as in [the source inventory](FEATURE_INVENTORY.md); they are not fresh insurer acceptance.

## 1. Product and system boundary

ClaimTrace supports **claims-stage revenue protection and recovery for South African life and funeral insurance**:

1. Prepare/reconcile authorised claim, policy, party, document and payment records inside one insurer's isolated data plane.
2. Produce explainable **leads for people**, with original-source provenance, limitations, innocent explanations and a next verification step.
3. Record separately authorised human decisions, investigation/correction/appeal work and financial outcome evidence.
4. Report distinct exposure, verified error, recoverability, legal approval, issued demand, receipt, reconciled cash, prevented payment and costs. Never turn a flag, graph edge, model score or court/repayment document into cash.

The existing product, routes, history, sample workflows and licences are preserved. This is not a replacement claim-administration, banking, legal-filing, insurer identity or national verification service. Target requirements below must not be mistaken for controls already implemented across every route/store.

### Source surfaces and observed limits

| Surface | Relevant current source | Requirement boundary |
|---|---|---|
| Core outcome ledger | `src/lib/engine/ledger.ts`, `types.ts`, `ledgerStages.ts`, `rules.ts` | Live/backtest, dual-signoff and net cash logic exist. It aggregates entries, not a canonical transaction ledger. Legacy defaults/labels are not agreed insurer terms. |
| Retrospective review/event replay | `sixMonthReview.ts`, `claimLedger.ts` in `src/lib/engine/` | Sample decisions and staged events exist. Same-event-ID retries are deduplicated; new-ID reused receipts and cross-ledger duplicates are not fully controlled (P5-G01). |
| Versioned claims/adverse action/appeals | `server/workspaceApi.ts`, `rbacMatrix.ts`, `apiIdentity.ts` | Proposal/independent approval and some appeal paths exist. Status strings and guards are not a complete validated state machine (P5-G05). |
| Versioned savings/fees | `server/savingsLedger.ts` | Separate proposed/confirmed/reversed entries and statements. Descriptive dedupe and historical Class B D1 arithmetic are not insurer transaction identity/pricing approval. |
| Recovery and operational drafts | `server/recoveryApi.ts`, `enterpriseOperations.ts` | Recovery payments/reconciliation and separately persisted drafts exist. Local recorded clearing or approval is not proof of actual banking, legal entitlement or external dispatch. |
| Evidence/death/consent | `server/evidenceOriginals.ts`, `src/lib/engine/vault.ts`, `deathCorroboration.ts`, `consent.ts`, `server/popiaApi.ts` | Hashes/classes/groups/consent records support review, not authenticity, real death verification or lawful-authority certification. |
| Intake/configuration | `server/claimsFileParse.ts`, `documentClaimsParse.ts`, `src/lib/engine/insurerProfiles.ts`, `claimsFileIngest.ts` | Example mock profiles and heuristic adapters are not UMA/Liberty field mappings. No authorised customer map is supplied here. |

## 2. Actors, authority and separation of duties

| Actor/concept | Purpose | Required authority boundary |
|---|---|---|
| Insurer data owner / claims operations owner | Supplies exact source meaning, policy/benefit versions, mapping and reconciliation totals | Approves only their own insurer/environment/purpose; cannot authorise another insurer's data plane |
| Policyholder, insured/life assured, proposer and premium payer | Distinct policy/cover/funding relationships | Must not be merged because names/phones/accounts match; explicit provenance and relationship validity dates |
| Claimant and beneficiary | Submit/represent a claim or receive an authorised benefit | Claimant may differ from insured/beneficiary/payer; entitlement and representation verified under insurer policy, not inferred from a token/name |
| Agent / broker / provider / funeral parlour / doctor | Originator/service/document-source context | A concentration, shared contact or reused document is a lead, never a verdict or proxy demographic score |
| Assessor / investigator / senior investigator / Head of Forensics | Review evidence, rule explanations, benign alternatives and affected principal | Named authenticated reviewer with object/portfolio/purpose scope; no payment or unilateral adverse-action authority inferred from a job title |
| Claims manager / delegated decision maker | Decide claims and approve/reject adverse-action proposals within authority | Adverse proposer cannot approve their own proposal; limit/expiry and review reason recorded |
| Legal / Head of Recoveries | Assess entitlement, accessible assets, route, scope and demand drafts | Legal and contractual authority must be evidenced; no automatic demand, litigation or inference of enforceability |
| Finance maker and independent Finance/Forensics checker | Validate source payments, costs, receipts, attribution and reconciliation | Actual distinct authorised identities and evidence, not two booleans, repeated names, demo headers or a caller-supplied approver ID |
| Appeal reviewer | Consider representations/corrections and uphold/overturn within insurer rules | Independent of original approver; future full conflict-of-interest rules and linkage checks require accepted policy |
| Compliance / Information Officer / privacy owner | Purpose, lawful authority, disclosure, retention/holds and incident review | Software consent flags do not determine legality; authority and jurisdiction/transfer requirements confirmed separately |
| Insurer administrator / support / executive | Manage grants or see permitted operational/control summaries | Administration/support does not grant unrestricted claimant-data or financial approval rights; control metadata excludes PII |
| Model / rule / browser / scheduler agent | Prepare bounded explanations, proposals and drafts | Not a human reviewer. No authority to repudiate, pay, amend beneficiaries, contact claimants, submit portals or issue recovery demands |

Legacy roles (`head_of_forensics`, `finance_cfo`, `legal_recoveries`, etc.) and versioned roles (`finance`, `claims_manager`, `legal`, etc.) coexist. `server/rbacMatrix.ts` includes sample aliases. **A role label/alias is not an insurer-authorised grant.** Each insurer must approve a separate role/limit/portfolio matrix and named identity roster; actual values remain TBD.

## 3. Two distinct workflows

### W-PRE — Pre-payment claims review

1. Authorised intake retains original bytes and source claim/policy/beneficiary/payment-instruction identifiers. Validate mapping, currency/unit/date and record completeness/rejections; unknown does not mean clean.
2. Keep source claim/policy status separate from review status. Required-document completeness, death evidence, beneficiary/consent relationships and rule findings may require human work; a check result never becomes a claim decision by itself.
3. Reviewer records evidence classes, independent source groups, benign explanations, amount at issue and a reasoned proposal. Request/correction/hold/decline/reduction paths require the relevant authority; high-impact action requires independent approval.
4. An approval may prepare a payment instruction within approved limits. **Instruction is not dispatch, settlement or proof of payment.** This build records `instructed_not_dispatched` and does not send money.
5. A flag/temporary hold is not final prevented payment. Recognise incremental prevented value only after evidenced avoided disbursement and independent Forensics/Finance attribution under agreed insurer terms, with reversal if later paid/released.
6. Preserve the claimant's representation/correction/appeal route. An overturned action returns to the appropriate reviewed state; it never automatically pays, erases history or reports a recovery.

### W-RETRO — Review of already-paid claims

1. Authorised historical upload reconciles source row count/payment totals and stable payment identities, including corrections, partial payments and reversals. Exclude incomplete amounts from quantified totals with explicit gaps, not invented zeroes.
2. Link multiple findings to one canonical loss/payment allocation. Display suspected anomaly value once; a legitimate multi-policy claim, shared family account or copied import must have innocent-control review.
3. Human investigation may clear the alert, confirm an administrative/duplicate/overpayment error, or escalate. A “confirmed fraud” legacy outcome label is not a rule/model verdict or legal finding; a specific authorised evidentiary determination is required.
4. Separate verified incorrect principal from potential recoverability, legally approved pursuit and an issued demand. Record source/asset limitations and legal review; **no autonomous recovery action**.
5. Record actual unique receipts independently of reconciliation. Finance matches bank evidence and allocations, records reversals/refunds/costs, and approves the accounting trail with independent review.
6. Report gross verified components and complete net benefit without counting the same loss or receipt across stages, months, portfolios, imports or ledger surfaces. Preserve appeal/correction adjustments and source history.

## 4. Canonical data and state requirements

The [glossary](DOMAIN_GLOSSARY.md) separates observed source tokens from proposed target concepts. Target records need at least:

- **Claim/policy:** insurer-scoped canonical/source references; source system and batch/file/row; policy/rule/benefit versions and validity dates; original source status/history; separate review state; insured/party/portfolio links; claimed/approved/paid amounts and currency/unit provenance.
- **Parties and relationships:** insured, policyholder, proposer, payer, claimant, beneficiary and representative as separate role assignments with source, verification status, effective dates, purpose/authority and correction history. A match is a hypothesis until reviewed; hashing/tokenising does not remove privacy obligations.
- **Payments/loss allocations:** stable outgoing payment identity, source aliases and reversal/correction lineage; principal lawfully due/incorrect; unique affected-amount allocations. Portfolio access must not create a second economic transaction.
- **Receipts and costs:** unique incoming bank/receipt identity, cleared/uncleared status, allocations to principal/cost/interest where explicitly authorised, evidence references, reviewer, effective/received/reconciled times, reversal/refund links. Costs and fees each have their own non-duplicated identity and agreed accounting basis.
- **Evidence:** sealed original reference/bytes/hash, extraction version/locations, immutable original values and correction records, evidence class, claim/party links, source independence/limitations and reviewer. Integrity hash is not authenticity or truth.
- **Investigation/recovery:** finding IDs and overlap group, status/owner/next step, benign explanations, decision reason/evidence, legal scope/valuation, route/proposal/approval, demands as drafts versus issued evidence, receipt allocation and appeal state.
- **Consent/other authority:** responsible party/purpose/scope, data categories/subject, source/notice/authority reference, recipient/processor, validity/withdrawal/retention/hold, independent review and cross-border assessment where applicable. Never substitute a `consent_id` string for legal/purpose approval.
- **Audit/approvals:** event/command/idempotency IDs, insurer/tenant/object/portfolio/purpose scope, authenticated actor and delegated role/limit/version, before/after reference, UTC time and source offset, evidence/config/rule versions, decision/approval/reversal links and reason. Replays must not leak another tenant's response.

Amounts in proposed canonical contracts use integer minor units with currency and explicit rounding. Existing helpers also use floating ZAR and some API handlers use open strings or accept inadequately constrained numbers; this outcome **does not claim canonical validation is implemented**. Validate integer/range/finite/positive-or-authorised-adjustment rules per event, linkage and state transitions before insurer use (P5-G05).

## 5. Money recognition and overlap rules

The ten precise definitions/formulas and evidence requirements are in the [glossary](DOMAIN_GLOSSARY.md) and [JSON contract](insurer-requirements.json). Standing invariants:

1. Suspected, confirmed error, potentially recoverable, legally approved, demanded, received and bank-reconciled are **stages/views of overlapping principal**, not additive savings buckets.
2. Pre-payment prevented value and post-payment recovered principal cannot both recognise the same rand. A claim may have multiple paid/unpaid components only with separately evidenced allocations.
3. Duplicate findings/imports/event snapshots/receipt aliases cannot create additional economic value. Event-ID retry protection alone is insufficient. P5-G01 remains open with two executable desired-contract TODO assertions; neither is a pass.
4. Keep gross reconciled principal and net recovery/benefit labels distinct. The core ledger's `bank_reconciled_cash_received` currently contains **net cash after legal costs**, whereas replay's bank-reconciled stage is gross. Do not subtract those costs twice or silently join the two totals.
5. Target net benefit may be negative. Unknown costs produce an incomplete net, not a guessed positive number. An actual known zero must remain distinguishable from missing; some existing KPI helpers treat zero review cost as unknown.
6. A judgment, promise, arrest, model score, legal route, signed draft or queued notification is not received/reconciled cash. Avoided future litigation spend stays a separately labelled estimate, not the cash-recovery headline.
7. The current 10% unauthorised-policy booking factor, Class A/B fee arithmetic and 15% document sandbox are **observed defaults**, not agreed UMA/Liberty commercial or accounting terms. Class B Decision D1 remains unresolved. No debt, invoice or entitlement is created by a sample calculation.

### Testable synthetic example (requirements, not customer outcomes)

A paid synthetic claim has recovery initiated R1,000, receipt R600 and bank reconciliation R400; a **different unpaid** claim has independently evidenced prevented payment R500. Gross eligible components are R900 (400 + 500), **not R2,500** (all four stages added). If actual attributable unique costs are R150, target net is R750. If costs are unknown, net is incomplete. A second finding against the same original payment adds no principal; a retry with a new ID against the same receipt must also add no receipt value (currently an open contract test).

## 6. Separate UMA and Liberty acceptance workbooks

`insurer-requirements.json` is a **documentation-only candidate**, not `InsurerProfile` runtime configuration. Both profiles have `field_map: null`, all source columns/transforms null, every setting `TBD`, all actual data-plane identifiers null, no workbook approval and `release_authorised: false`. Do not load it into the application as a live connector.

| Configuration dimension | UMA | Liberty | Independent acceptance evidence |
|---|---|---|---|
| Exact legal entity, contracting/customer role, data owner | TBD; “UMA” is the owner's label, not an invented entity | TBD; exact Liberty entity/business unit not inferred | Separate authorised entity/purpose record |
| Claim/policy/party/payment/receipt/portfolio source fields | TBD workbook and approved transform per field | TBD workbook and approved transform per field | Separate signed mapping revisions and synthetic fixtures; no mapping copied from mock profiles |
| File formats, sheets/tables/pages, encoding and rejection rules | TBD accepted subset/version of CSV/XLSX/PDF/JSON | TBD accepted subset/version of CSV/XLSX/PDF/JSON | Original-byte preservation and row/amount reconciliation, unreadable/ambiguous-file rejection |
| Claim/policy statuses and transition history | TBD mapping; no guessed paid/declined/active status meanings | TBD mapping, independently reviewed | Source/history/review/payment separation, unknown/unmapped states held for review |
| Product, benefit types, waiting/grace/cover/exclusion/claim rules | TBD approved policy/rule/benefit versions and effective dates | TBD independently approved versions/effective dates | Insurer-supplied authorised rulebook and non-adverse review cases, no fabricated policy terms |
| Payment reference, receipt identity, partial/reversal/duplicate rules | TBD canonical identity and aliases | TBD independent identity and aliases | New-ID duplicate/import/overlap tests, split allocations and reconciled balances |
| Source time zone / dates / timestamps | TBD; Africa/Johannesburg display is only a proposal | TBD independently, even if eventually the same | Original offset/date semantics, ambiguity rejection and UTC export evidence |
| Currency / amount units / rounding | TBD; ZAR/integer cents are proposed application conventions | TBD independently; no inferred FX rules | Cent-boundary, thousands/decimal, missing-unit and unsupported-currency fixtures |
| Named reviewer identities, roles, approval limits and appeal policy | TBD roster, MFA, grants and independent signoffs | TBD separate roster/grants/signoffs | Negative maker-checker/portfolio/appeal/revocation tests; not demo-header identities |
| Fees, costs, tax, basis, attribution, invoices and reversals | TBD contract/accounting approval | TBD separate commercial/accounting approval | Finance-approved rate/basis/rounding and cost reconciliation; D1 not presumed agreed |
| Environment, purpose, lawful authority, residency/retention/holds | TBD exact environment and authority | TBD separately | Independent legal/privacy/Information Officer review and retention/incident/restore acceptance |
| Data plane / keys / storage / queues / backups / credentials | All actual identifiers TBD | All independently TBD, no shared claims resources | Distinct deployment and isolation/restore records; no data/credential/model-training reuse |

### Common acceptance tests, independently executed and signed for each insurer

Each of **UMA** and **Liberty** must separately satisfy every `acceptance_criteria` entry in the JSON contract. Shared code or an identical criterion ID does not constitute shared evidence or one insurer's acceptance of another's configuration.

- **AC-MAP-01 / AC-FMT-01 / AC-TIME-01:** approved exact workbook, supported formats and locale/unit rules; reconcile rows and totals; reject unknown/ambiguous mappings and retain correction provenance.
- **AC-STATE-01 / AC-PARTY-01 / AC-EVID-01:** approved source states, policy/benefit/party relationships, preserved original evidence and reviewable findings/benign controls; missing verification never becomes a clean/false claim verdict.
- **AC-REVIEW-01 / AC-APPEAL-01:** named scoped actors, independent high-impact/financial reviews, representations/corrections and outcome-specific appeal transitions; no automatic adverse decision or payment.
- **AC-FIN-01 / AC-FEE-01:** canonical payment/receipt allocation, no cross-stage or cross-import double counting, approved accounting/pricing and bank evidence, reversals and complete cost basis. P5-G01/G02/G03 must close before claiming these pass.
- **AC-ISO-01 / AC-AUDIT-01:** isolated plane/keys/identities/portfolios/backups, tenant/object-scoped replay and immutable source/correction audit; control-plane metadata contains no claim PII.
- **AC-RELEASE-01:** exact insurer/environment/purpose authority and completed applicable baseline, rights, security, native/browser, privacy, Finance and restore gates. Fix maps at final hardening; do not waive other holds.

No criterion has an accepted verdict in this outcome. Required reviewers are **owner functions**, not fabricated named approvers or completed signoffs.

## 7. Non-goals and prohibited interpretations

- No automated repudiation, hold/reduction application, payment/beneficiary change, claimant message, portal Submit, recovery demand or legal filing. Human authorisation of software evaluation is not permission for any of these.
- No demographic/proxy risk scoring or inference of wrongdoing from shared phones, accounts, addresses, language, age, location or family relationships. Existing illustrative weights/signals do not constitute insurer-approved risk models.
- No unsupported national/medical/bank/death/identity/telecom/asset verification claims; a sample adapter, model score, public map or two labelled groups is not an authoritative external lookup.
- No cross-insurer claims, identity linkage, training, credentials, queue, backup or storage sharing. Common code/templates and non-PII management metadata only.
- No invented UMA/Liberty fields, products, policy clauses, authorised roles, legal basis, fee agreement, acceptance, recovered cash or willingness to pay.
- No rewriting/removing existing product history, guarded release policy, notices, tests or deferred failures to satisfy a requirement on paper.

## 8. Lock status, open decisions and change control

This is a **versioned requirements candidate**, not a claim that all targets are implemented or owner/insurer-approved. P5-G01–G06 in the JSON and verification report must remain open until actual evidence closes them. Two newly specified duplicate-posting contracts are TODO/expected failures, not green coverage. Existing deterministic regressions and synthetic state-path tests cover only their named subset.

A later implementation must reference the requirement/gap ID, preserve original records and correction lineage, update tests and mappings in the same reviewed change, reconcile competing ledger representations without repricing history, and retain all licence/native/release restrictions. Do not invent missing authority, install held components or silently merge the main-only Fabric workspace under this outcome. Prompt 6 and later are not started here.
