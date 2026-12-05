# ADR-005 — All-feature reports and case-specific court-submission evidence

- **Status:** PROPOSED_AWAITING_REVIEW; target report/court pipeline not implemented or accepted.
- **Date:** 2026-11-29 UTC.
- **Owner requirement:** full production product, every feature contributes to claims-manager/investigator final reporting, and final deliverables include a **court-ready submission document**. No MVP or deferred core feature delivery.
- **Required reviewers:** claims manager, investigator/evidence custodian, Finance, privacy/disclosure owner, architecture/security and insurer-appointed counsel plus actual deponent/expert as applicable. Names, case/forum/rules/templates and approvals: **TBD**.

## Context and current limit

`src/lib/engine/legalPack.ts` generates sample synthetic demand/notice/referral drafts. `server/historicalAuditJobs.ts` produces synthetic review exports; `server/enterpriseOperations.ts` handles reviewed operational drafts. None substantiates a complete legally approved court filing, actual signed testimony, service, admissibility or entitlement to recovery. Existing sample legal assertions/deadlines and blank signature fields must not be promoted to verified law, facts or authority. Preserve code/history/notices pending scoped legal review, not remove the sample banner or fill invented facts.

A complete report must combine all required feature capabilities without treating every data point as probative or exporting all personal data. Identity/MFA/backup/navigation/release features contribute **control/authority/method attestations**, not claimant guilt. Graphs, model/media scores, provider concentration and shared phones/accounts are review leads with benign alternatives, not verdicts or demographic/proxy risk. A relevant negative, conflict or unknown belongs in the dossier; a missing required feature blocks shipment.

## Proposed decision

Implement a **versioned contribution → canonical review → immutable snapshot → render/verify → human-approved release** pipeline inside each insurer plane. It produces:

1. **Claims-manager report:** period/cohort/coverage, unique claims/payments, review priorities/actions, operational/corrective/appeal status and separate verified financial components/costs. Show sample/simulated/not-run/unknown states explicitly; avoid duplicate findings or overstated recoverability/cash.
2. **Investigator dossier:** sourced timeline, parties/relationships/match ambiguity, complete finding/evidence matrix, source locations, originals/annotations, fact/allegation/inference/hypothesis classes, independent corroboration, contradictory/exculpatory material, benign explanations, interviews/representations/corrections, methods/versions/limits and next lawful human verification steps.
3. **Case-specific court-submission package:** counsel-selected compliant document(s), factual schedules, expert/deponent statements where required, indexed annexures/originals/custody/hash manifest, principal/receipt/cost reconciliation, actual review/signature records, minimised redactions/disclosure schedule and integrity/reproducibility verification. Exact forum/procedure/format/source requirements are supplied and approved by counsel, not guessed from a template name.

All 34 inventory features have explicit module/report contributions in [the architecture register](../delivery/target-architecture.json) and [matrix](../delivery/REPORT_EVIDENCE_CONTRACT.md). All are required; no silent exclusion, unapproved alternative or held placeholder can satisfy capability acceptance. The intentionally retired standalone route contributes its working preserved compatibility/navigation behaviour, not a false requirement to restore an abandoned page.

## Contribution and snapshot contract

Each contribution binds insurer/case/portfolio/purpose; feature/rule/model/parser/config versions; run/source IDs/hashes/locations; actual adapter mode; evidence class, reviewer disposition and authority; facts/unknowns/conflicts/benign alternatives; economic allocation/currency links; retention/disclosure restrictions; and approval receipts. A feature available but not applicable/not run in a particular case records reason, scope, authorised reviewer and consequences. **Not-applicable per case is not permission not to build the feature.**

Material approvals/financial/state reconciliation finish before report finalisation. Report renderer reads one frozen authorised snapshot, not mutable browser state/live cross-store joins. Source originals and derivative annotations remain distinct. Snapshot/report/manifest versions are immutable and content-verified; later corrections create a superseding version with withdrawn/superseded status and downstream review, never overwrite signed content or silently modify an annexure.

All-feature participation means a complete **contribution/coverage ledger**, not inserting every raw signal, irrelevant training fixture, secret, backup or other claimant's data into a court annexure. Counsel and privacy reviewers approve relevant inclusion, exclusions, redactions and disclosure authority, preserving full protected provenance and exculpatory material. A hash proves bytes, not truth, lawful collection, legal admissibility or trusted timestamp identity.

## Court-specific readiness gates

- **Forum and authority:** counsel-approved exact forum, matter/case identifiers where applicable, applicable rules/templates/version, collection/disclosure/representation/retention/hold authority and authorised use. Legal sources/interpretations and signatures are not supplied by the app or model.
- **Factual foundation:** every material assertion has traceable original/provenance and reviewed class; distinguish what a witness knows, what a source alleges and what a method infers. Preserve contradictions/innocent/exculpatory explanations, uncertainties, missing evidence and later corrections. Do not fabricate certainty or suppress adverse-to-the-case material.
- **Evidence custody:** immutable IDs, original binary and validated hash/size/MIME, acquisition source/time/timezone/actor/authority, transfers/reads/copies, extraction/version/locations, separate annotations and redactions, disclosure and export receipts. Retention/holds/deletion are legally reviewed; no blanket permanent personal-data retention inferred from append-only audit design.
- **Methods and experts:** explain exact rules/models/versions/settings and scope, calibration/test/known failure limits, reproduction inputs/environment and independent human/expert interpretation where required. Media/model scores and relationship graphs alone never establish authenticity, fraud or guilt. No tool/model text presented as sworn evidence.
- **Financial proof:** original outgoing payment/entitlement/incorrect allocation and independent receipt/bank/cost/fee reconciliation; separate suspected/confirmed/potential/legal/demand/received/reconciled/prevented/net values. No double-counting, fabricated bank proof, sample rate, speculative asset value or judgment-as-cash.
- **Document/bundle quality:** case identifiers, consistent headings/pagination/bookmarks/cross-references, exhibit/annexure index, readable faithful originals/copies/translations where applicable, reviewed redaction/inclusion/exclusion schedule and machine-readable manifest/hash verification. Exact file formats/signature/e-filing/size/page rules await counsel; no unsupported claim a PDF is automatically court compliant.
- **Actual people and signatures:** independently recorded investigator/evidence custodian, Finance, deponent/expert and counsel reviews as applicable, bound to final artifact/manifest versions and actual delegated authority. Unsigned witness/declaration templates remain DRAFT; no model-signed statement, invented oath, signature, expert opinion, bank receipt, counsel approval or court acceptance.
- **Controlled release:** incomplete/missing original/custody, unreviewed material contradiction, missing legal/forum/disclosure approval, tampered manifest or missing required signature blocks final case-specific submission status. Preserve an explicitly incomplete internal draft for remediation. No autonomous filing, service, claimant contact, portal Submit or demand dispatch. Separately authorised human/legal staff controls any actual submission; court decides admissibility and outcomes.

## Tests and acceptance before any readiness claim

1. Complete source → all-feature contribution → review/correction → frozen manager/investigator/court artifacts → independent manifest/original/annexure verification on representative synthetic cases, with every economic transaction counted once.
2. Tamper/missing-original/wrong-case/tenant/purpose/expired authority/unsigned/modified-after-signature/contradiction tests deny finalisation or controlled access, without hiding original evidence. No blank signature gets a PASS.
3. Review negative/benign and mixed paid/unpaid/partial/reversal cases; every conclusion traceable, unknowns honest and all representations/exculpatory material accessible to authorised reviewers. Reproduce report exactly from recorded snapshot/method versions, with renderer/version metadata.
4. Verify full rights/licence/native/runtime of every feature contributor, robust job/render limits, complete report sizes and no truncated export success. Restore/reproduce in isolated plane with access/deletion/hold controls; no whole-directory key mirror.
5. Obtain case-specific counsel/source/signature/disclosure acceptance under exact governing requirements. This ADR is **not legal advice, an admissibility guarantee, signed testimony, proof of fraud or a court-ready artifact itself**.

## Consequences and migration

Report aggregation is its own domain module with provenance and no independent authority to alter claims/ledgers or upgrade evidence classes. Rendering may be a bounded worker but must not leak case material into a shared service or remote model. Full-stack UI/API/storage/jobs/exports/audit are all necessary day one; a standalone sample PDF generator is insufficient. See unexecuted migration stages MIG-0–MIG-7. Prompt 8 is design only: no formatter, legal template, schema, object store, signature system, filing action or report runtime is implemented in this outcome. Review this ADR before implementation.
