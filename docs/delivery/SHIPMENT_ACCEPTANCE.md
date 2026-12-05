# Shipment contract — retrospective assessment then live pilot

**Owner requirement recorded 2026-11-29 UTC; acceptance candidate, not a signed insurer contract or ready-to-ship declaration.** Read with [structured manifest](shipment-requirements.json), [requirements](PRODUCT_REQUIREMENTS.md), [threat model](THREAT_MODEL.md) and [verification](PROMPT7-VERIFICATION.md).

## Owner's clarified delivery target

1. The insurance company tests the app using **its past six months of already-paid claims**, to assess whether it can identify paid claims needing fraud/error investigation.
2. After accepted evaluation and explicit authority/readiness approval, the insurer runs a **six-month pilot on real live claims**.
3. **All agreed deliverables must be available immediately when shipped.** Core features, reports/exports, evidence and correction/review workflows, security/privacy/Finance controls, operation/support/training/runbooks and integrations cannot be delivered as “coming during the pilot”. A placeholder, screenshot, disabled required function or TODO is not a completed deliverable.
4. **Latest owner clarification: every feature must be built; this is a full-stack production product, not an MVP.** All feature capabilities contribute reviewed evidence, leads or control/method attestations to the manager/investigator final reports. A **court-ready case-specific submission document/package** is also required, with preserved originals/custody, methods/limitations, financial reconciliation and actual required deponent/expert/counsel review/signatures. No automatic filing or software guarantee of admissibility. See [all-feature report contract](REPORT_EVIDENCE_CONTRACT.md) and [proposed architecture/ADRs](TARGET_ARCHITECTURE.md); design is not implementation or legal approval.

This clarifies delivery intent; it does **not** grant permission to load real historic records today, clear blocked dependencies, bypass release/security/legal gates or guarantee insurer payment. Historical claims are real personal/financial records too. Exact legal entity, environment, dates/cutoffs/time zone, mappings/status/policy/benefit meanings, format/volumes, reviewer authority, commercial scope/fees/payment milestones and performance thresholds require separate insurer agreement. UMA and Liberty remain independently configured/accepted data planes; do not assume both contracts are agreed from this message.

**Day-one capability is not fabricated future evidence.** All promised functionality, reporting templates/workflows and operations package must work at shipment; actual pilot findings, cash receipts, incidents and final six-month outcomes are recorded only as they occur. A final pilot outcome cannot truthfully be delivered before the pilot. The retrospective input/report can only be generated after authorised source receipt and review; the import, analysis, review and export capability must already be working, not built around the supplied customer data during testing.

## Stage A — six-month paid-claims evaluation

Before source receipt: exact insurer/environment/purpose/processing authority, independently accepted data plane/identity/access/retention/provider/restore controls, authorised mapping workbook and policy versions, agreed period selection and performance/quality protocol. Do not weaken `server/releasePolicy.ts`; the current build remains synthetic-only.

Day-one evaluation package/capabilities:

- Preserve source bytes/hashes and source-system transaction identities; reconcile file/row/amount/currency totals, unmapped/rejected/unreadable/unknown records and prior corrections. Prove the reviewed period is the agreed six months, not merely a UI title or six monthly rows.
- Show **human-review leads** with rule/source/config versions, source locations, affected unique principal, benign alternatives, limitations and next verification step. Duplicate findings against one payment cannot multiply value.
- Maintain independent human adjudication, representations/corrections, decision authority and audit; false positives and legitimate shared-family/provider/multi-policy controls matter. The app must not label a person fraudulent from an indicator.
- Freeze evaluation rules/thresholds and any holdout before scoring; prevent label leakage and tuning against a supposedly blind test. Compare the insurer's existing controls and distinguish incremental detections.
- Report reviewed/unreviewed and known/unknown outcomes, true/false positives under agreed adjudication, cohort/exclusion/quality limitations, reviewer effort and confidence/uncertainty. **Recall cannot be claimed without a representative independently reviewed denominator including unflagged claims.** No invented accuracy target, full-fraud ground truth or guaranteed loss discovery.
- Produce complete agreed candidate/claim/evidence/decision/export/management packs. Explicitly reconcile source/result/export hashes and no hidden truncation; current safe report limits require accepted scaling before promising arbitrary insurer volume.
- Keep suspected exposure, confirmed incorrect/duplicate principal, potential/legal recovery, demand, receipt, reconciled cash, prevented payment and net costs distinct. No “found” exposure passed off as cash, fees due or a saving. Existing duplicate-posting contracts still block acceptance.

The stage-exit threshold and authorised insurer review/signoff remain TBD. A passing synthetic example or identifying one duplicate is not proof of detecting all fraudulent paid claims.

## Stage B — six-month live-claims pilot

Start only after insurer acceptance of Stage A and separate explicit live-pilot approval: approved build/environment/purpose/dates, scope/volumes/roles, all technical/rights/privacy/security/Finance gates, operations/on-call/training/support, capacity objectives, incident/rollback/restore and representation/appeal procedures.

At shipment the pilot needs working authorised intake, scoped queues/review workflows, versioned evidence/rules/configuration, independent claim/legal/Finance approvals, no unapproved external effects, accessible corrections/appeals and complete reporting/monitoring. Accepted performance, availability and support arrangements must be measured on representative authorised synthetic workloads first, not guessed from a six-month calendar duration.

During the six months, record actual lead/adjudication/false-positive/claimant-impact outcomes, service/latency/capacity, representations/appeals, incidents/rule changes and verified financial components. Produce agreed interim/final reports from evidence with immutable history and unknowns. No automatic adverse claim, beneficiary/payment/recovery/contact/portal action. No claim that a received/cleared flag itself proves bank reconciliation or legal authority.

## No-deferred-deliverable manifest

`shipment-requirements.json` includes **all 34 inventoried capability IDs**, now explicitly `required_at_ship: true` and `silent_descope_allowed: false`, with working implementation and accepted report-contribution evidence required. Their historical source statuses are not replaced with optimistic PASS. Every `accepted` is false, acceptance evidence null, and `deferred_delivery_accepted` false. This is the full-product completeness checklist, **not** permission to reduce scope, resurrect a deliberately retired standalone page, install held technology without rights or claim a signed insurer contract.

- Retired `/workforce` compatibility needs an explicit accepted redirect/navigation disposition, not reinstatement of a retired product.
- Missing/main-only Fabric, separate Whisper preview, held Docling/model/native/browser lineage and n8n cannot count as delivered just because they appear in an inventory. Resolve source rights, approved architecture and working full-feature integration; unresolved required capability blocks shipment. The latest owner instruction does not permit MVP cuts, silent feature exclusion, unapproved substitution or licence bypass.
- Maps remain the owner's **final hardening task before ship**. “Fix last” does not mean ship broken maps.
- Existing P0/P1, P4/P5/P6 gaps, two financial failing TODOs, conditional runtime skip and unrun browser/human/native/rights/restore/insurer acceptance block shipment. No exceptions/signoffs fabricated here.

Before calling a build “shipped”: every agreed item must have build-bound working end-to-end evidence in the exact insurer plane, approved source/mapping/configuration, required human reviewers, user-facing deliverables and operational acceptance; run an independent complete scenario from source import through reviewed outputs/export/correction/audit and approved financial reporting, plus negative access/replay/restore tests. All artefacts must name the source/build/environment/period and limitations. No agreement, invoice or payment entitlement is inferred from a successful software test.
