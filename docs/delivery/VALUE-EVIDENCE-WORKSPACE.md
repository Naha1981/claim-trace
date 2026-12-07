# Proof-first insurer workspace

## Owner-requested outcome

Make busy insurer and investigation workflows easier without removing specialist capability. A defensible financial result must lead to inspectable evidence, not merely a dashboard total. CFO, IT, investigation, privacy and counsel questions must be answered with actual artifacts and named decisions. No application can guarantee that reviewers will have no legitimate objections.

This increment adds `/value-evidence`, available from Main navigation, module search, the overview and Reports. It complements SHIP-01/04/05; it does **not** replace the still-required trusted all-34-feature report/court release contract or grant held canonical persistence implementation authority. All current features remain accessible; maps/address, RICA/SIM, document forensics, relationship graph and AI agents are direct investigation-workflow destinations. No map/telco/model integration is silently substituted or represented as live by this change.

## Busy-professional workflow

1. **Investigation team:** triage a lead, corroborate originals and innocent explanations, record a reasoned human decision, then confirm the financial outcome with Finance. Specialist tools are available in context, not removed behind a simplified product tier.
2. **CFO & Finance:** separate recovered cash, incremental prevention and avoided spend; inspect one recorded ledger entry, its existing calculation, recorded bank/signoff indicators, same-case evidence metadata and outstanding proof requirements. No new grand total or overlapping recovery sum is introduced.
3. **IT & assurance:** review evidence needed for tenant isolation/access, source integrations, rights/privacy, audit/restore/capacity and release. Every checklist item is explicitly review-required and **not assessed by this interface**.
4. **Deliverables:** a selected-entry synthetic draft JSON dossier with a verifiable payload fingerprint; links to existing manager/forensic/Finance reporting and document workbenches. This is not a certified statement, court-ready package, signed financial approval or external delivery.

The interface starts without an automatically chosen case. Category changes clear selection. Conflicted snapshot IDs cannot be first-writer selected. Desktop and phone layouts, keyboard focus and explicit status/error messages are tested. Headline copy on the existing overview no longer describes a sample bank flag as cash already back or a temporary hold as a proven saving. Existing monetary calculations remain unchanged.

## What would prove value, rather than merely suggest it?

### Recovery

Original settled incorrect-payment record → approved loss classification → canonical incoming bank transaction → receipt allocation against the same loss/currency → independent bank-statement reconciliation → net refunds/reversals → distinct authorised Finance/investigation decisions → immutable as-of release snapshot and correction history.

Promises, demands, judgments, suspected exposure and AI findings are not recovered cash. Reconciliation, recognition and principal compensation must not be credited twice. Cost and attribution treatment require an actual Finance decision. “Recovered revenue” may in fact be recovery of claims expense under the insurer's accounting policy, not premium revenue; the product must not invent an accounting classification.

### Prevention

Timestamped intervention **before** a payable transaction → final lawful outcome → evidence from the payment system that the payment did not occur → independent existing-control/counterfactual comparison → incremental non-overlapping attribution → actual Finance approval, with false positives, appeals, later payments and costs accounted for.

A payment hold, repudiation label or backtest alone does not prove a saving. A claims-cost benefit is not automatically protected premium revenue. A financial counterfactual must be defensible, not an arbitrary fraction of flagged exposure. Historical opportunities remain separate from prospective measured outcomes.

### Net benefit and ROI

Only non-overlapping independently approved outcomes under a reviewed attribution policy, less actual review/legal/operating costs, can support a net-benefit statement. No ROI is asserted by this workspace without the full cost basis. Recognition is not subtracted from outstanding a second time after cleared receipts. All period, currency, cohort and baseline assumptions must be frozen and inspectable before an actual release.

### Specialist evidence

- A map/address match is corroborative evidence, not proof of occupancy, ownership, asset value or recoverability. Preserve provider/source version, match confidence/limitations and the human verification result.
- RICA registration does not establish current SIM possession or malicious intent. SIM-swap signals require lawful provider lineage, timing, missing-data handling and innocent explanations.
- AI output remains advisory. Retain run/model/tool/source references, contradictions, limitations and the human decision; do not treat fluent text as source proof.
- Counsel requires case/forum-specific originals, custody, disclosure, contradictions/exculpatory material and actual expert/deponent/counsel review, not a generic court-ready badge.

## Implemented evidence boundary

`src/lib/engine/valueEvidence.ts` creates a **sample metadata review** of one explicitly selected entry from the server-supplied workspace snapshot. Entries currently lack their own insurer FK in the legacy input type, so their scope is inherited from that existing server snapshot; this helper is not an authorisation or tenant-isolation service. Same-case evidence is filtered by exact insurer and case reference and labelled `same_case_metadata_only_not_outcome_binding`. It does not join arbitrary independent recovery API IDs or infer transaction lineage from a title/hash.

Snapshot-ID deduplication uses the existing ledger partition: identical entries collapse, conflicting IDs are held. Related metadata conflicts are held separately. This does not resolve economic transaction aliases. Monetary snapshots must be finite non-negative exact hundredths within a safe numeric range; malformed records cannot produce a dossier. The original sample evaluation and rule configuration are included unchanged. Recorded distinct names are indicated separately from authenticated authority; sign-off flags do not produce an approval receipt.

The dossier allowlists ledger fields and evidence metadata. It excludes unrelated entries, source summaries, uploader identities, custody prose and unknown extra server fields. Export never fetches originals or contacts a third party. React escapes visible text; the export is JSON, not spreadsheet formulas or executable HTML.

Every dossier has `classification: SYNTHETIC_DRAFT_NOT_RELEASED`, `real_outcome_proven:false` and `release_authorised:false`. All required proof checks remain `NOT_ESTABLISHED`, even when metadata is tagged Verified Fact, an original-stored flag is set or the sample calculation counts an amount. “Not established” is **not** displayed as zero measured value.

Selection, source refresh, scope change and component unmount invalidate pending fingerprints. The page independently reads a fresh server-authorised workspace snapshot. Request role, generation, abort/sequence and browser-session markers withhold obsolete reads; the authenticated server actor is never required to match the UI display role. Finance, Legal, Underwriting and Compliance actors can use the workspace without impersonating Forensics. Existing browser-session markers are checked before and after hashing; workspace/session events hide old rows while a fresh scoped server read is pending; no bootstrap or previous-role fallback is used. A direct inner-workspace scope failure requires reload. Markers are never persisted, logged or exported. These local stale-view protections are not proof of server revocation, secure tenant isolation or multi-user transaction enforcement. Only the existing server controls access.

## Draft export verification

The JSON envelope contains:

- `payload_json`: the exact UTF-8 JSON string containing the selected draft dossier;
- `payload_sha256`: SHA-256 of that string's UTF-8 bytes;
- explicit format and hash-scope descriptions.

To verify, hash the **exact extracted string**, not a re-serialised parsed object and not the whole envelope. A matching hash detects a changed payload relative to that digest; it is not a signature, authenticity proof, trusted timestamp, immutable storage anchor or release permission. A caller can fabricate a whole internally consistent draft. No release/archive/outbox state is created. Download success is described as **requested**, not proof the user's browser received the file.

## Validation and remaining gates

New engine, component and browser controls are in `valueEvidence.test.ts`, `ValueEvidenceWorkspace.test.ts`, `ValueEvidencePage.test.ts`, `ValueEvidenceCopy.test.ts` and `tests/e2e/value-evidence.spec.ts`. Local execution evidence and source/protected-file hashes are in `value-evidence-workspace-evidence.json`.

The P10 source-review inventory is refreshed for reviewed changed/additive UI/helper files only. This is implementing-agent source review, not a gatekeeper disposition. All twelve DB gates and all seven shipment packages remain open; actual Finance, IT/security, privacy, rights, insurer and counsel acceptance is not manufactured. Production schema, migrations, bank/source adapters, authentication controls, Render configuration, storage and sign-in secrets are unchanged. Existing full-product, independent-plane, actual historical/live-pilot and maps-last hardening obligations remain.
