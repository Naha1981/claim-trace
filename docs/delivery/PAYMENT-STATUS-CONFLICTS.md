# Same-claim payment-status reconciliation hold

## Bounded change

Newly computed analyses no longer take the first source row's payment status for an exact claim reference when normalized status kinds disagree. The shared resolver compares the existing paid/pending/rejected/unknown kinds, not raw strings: paid/settled and pending/open are not conflicts. A paid/pending, paid/rejected, paid/unknown or pending/rejected claim is held as unknown for action eligibility, independently of row order. Different exact references remain separate; no case-folding, alias matching, chronology, transition or bank settlement is inferred. All-unknown rows remain unknown without inventing a distinct conflict between unknown labels.

Original input rows and original historical source bytes remain unchanged. Source-labelled portfolio counts and amounts retain all rows, including contradictory ones; these are not verified paid balances. Conflicting references contribute no inferred paid flagged exposure, recovery candidate, paid-only cohort/outlier population, pending flagged exposure, duplicate-payment surplus or pending funeral clock. Applicable duplicate/timing/document review leads remain visible. Claim exposure/priority remains an unverified review lead, not a loss, stoppable balance or recovery entitlement.

Quick screens and the six-month panel disclose the reconciliation hold. Review candidates carry `payment_status_conflict` and sorted `source_status_kinds`; the overview and quick summary count conflicting exact references. CSV and newly generated historical PDF/XLSX disclose these fields. A legitimate transition, separate benefits or an export error may explain the discrepancy: obtain original transaction history before action, not an accusation or automatic adverse action.

Existing triage places unknown claims in class C; the existing local event replay guard rejects prevention/recovery initiation on unknown status, even with a local decision. This does not establish a trusted authority boundary or server-side approved snapshot. Other first-row descriptive fields, identity reconciliation, alias policy, source-specific semantics, signed/invalid money, reversal netting and unique settled transaction identity remain separate work.

## Retained compatibility and operations

Optional review fields preserve old payload compatibility. Newly generated exports say **not recorded** when old retained results lack the metadata; they do not fabricate conflict clearance. Existing result snapshots, already-stored exports and browser drafts are not migrated or requalified. Export caching retains first-stored exact bytes. Reconciliation or authorized regeneration requires separate review; do not reset jobs or rewrite evidence to obtain a different result.

No Render action, storage/configuration/sign-in secret changes, deployment, SQL/schema/transport/parser/auth/authority/money-command changes or release bypass. Historical job changes are report content only; lifecycle, leases, source hashing, artifact hashing and export cache behavior stay unchanged. Persistence source-review hashes are refreshed without accepting any gate; shipment inventory hash only is refreshed. All 12 production DB gates remain unaccepted. Full-product/report/court/pilot/independent-plane and maps-last requirements remain; named architecture/data-design reviews and production release holds remain unresolved. Non-synthetic mode continues to be refused.

## Executed verification

- Initial nine resolver tests on the unchanged implementation: **0 pass / 9 fail**, including first-row paid versus expected unknown. This capture predates the three additional controls.
- New resolver/eligibility/panel/CSV controls: 12 tests. New route controls: three CSV (both orders), Excel and text-PDF tests. New historical worker/source/PDF/XLSX control: one test. **16 additional tests** overall, no new skip/waiver.
- Broad cross-layer selection: **528 pass, 0 fail, 0 skip**, including existing leakage/review/ledger/triage/intake/historical/persistence/startup controls.
- Full diagnostic baseline: **1,345 unit pass / 1 existing media skip / 0 fail; 100 component pass; 38 synthetic acceptance pass / 6 invariants**. Typecheck, ESLint, licence, non-strict provenance, wording, build, static lock and browser collection pass. Strict provenance remains blocked on 28 reviews; overall baseline remains **BLOCKED, exit 2**, not release approval. Browser collection alone is not browser execution; exact-head configured CI must separately execute the synthetic Playwright step before autonomous engineering merge.
- [Structured evidence](payment-status-conflict-evidence.json) pins source/test/protected hashes and local execution identities. Tests use fictional data and owned temporary state. HTTP controls mount actual routers but do not establish deployed authentication, production storage, owner download access or insurer acceptance. Review-panel server rendering is not an interactive browser test.

The initial full baseline preceded removal of unnecessary test-only `any` casts on the new typed metadata. Final tests/typecheck are rechecked separately in the evidence; no application behavior changed after that baseline. Historical capture files remain untouched. Session date: 2026-11-29; host timestamps are recorded as execution metadata, not silently used as the session date.
