# Review-decision browser save acknowledgment

## Bounded change

Scan and manager decision saves previously advanced displayed outcomes (and the manager queue) before a browser write that could fail silently. Unreadable retained decisions could become editable defaults. The new shared decision hook validates the retained envelope, preserves exact own claim references, and requires an exact same-key serialized readback before acknowledging a write. Existing storage keys and decision schemas are unchanged. Recognized outcome/action values and string rationale/time are shape checks, not trusted adjudication or source authentication.

Denied/malformed initial reads and failed, dropped or uncertain writes latch decision and money mutations for the mounted context. Acknowledged decisions and active decision drafts do not advance on failure; warnings do not expose private browser exceptions. Ledger holds reciprocally block decision changes. Manager queue advancement remounts the decision form by claim reference so the prior claim's rationale, action and outcome are not copied into the next claim.

Sample/clear actions check the second decision write too. These remain separate-key operations: an acknowledged ledger write may precede a failed decision write. The warning explicitly reports possible partial persistence; no rollback, automatic retry or atomicity is promised. Reconcile original records before retrying. Navigation can still discard a draft; the latch is not a server-side incident barrier.

## Verification

- Initial decision controls: **1 pass / 12 fail** on the old behavior; no harness/import failure counted.
- Final decision controls: **17 tests**; combined decision/ledger/form component selection **40 pass**. Includes thrown/dropped/uncertain writes, malformed/denied reads, failed decision clear and partial sample loading, reciprocal ledger holds, recognized outcomes, and prototype-like exact claim references.
- Broad cross-layer selection: **596 pass / 0 fail / 0 skip**.
- Baseline: **1,373 unit pass / 1 existing media skip / 0 fail; 140 component pass**. Synthetic acceptance, typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection pass. Strict provenance remains BLOCKED; overall baseline exits 2, not release approval.
- Built-app synthetic browser diagnostic: **12 pass**, including **5 new decision cases** exercising scan/manager quota and denied-read holds plus healthy manager queue reset. Seven existing ledger/form cases remain green. Uses existing scratch Chromium/libraries, fresh baselineEnvironment, and production mode solely for the local diagnostic app server to avoid the occupied dev HMR port. No new browser installation, external portal/model/provider or deployed target. Existing preview untouched. This is not browser provenance clearance or proof of owner download access.
- The persistence lexical inventory now lists the helper that directly accesses browser storage rather than its indirect scan caller. Source-risk reviews and all existing risk gates remain; the shipment report refresh remains expected BLOCKED. The first baseline/broad run exposed this stale inventory; it was corrected and both rerun without failures.
- Structured evidence pins changed inputs, unchanged protected files, log hashes and baseline results. Exact-head CI and implementing-agent review are recorded separately on the PR before merge.

## Remaining holds

Immediate browser readback is not durability, backup/restore, immutable approval, CAS, cross-tab concurrency, tenant/content identity, Finance authority, settlement or permission to process live data. Handoffs, costs/preferences and other browser stores remain outside this increment. Multi-key atomicity, same-name source scope, canonical persistence/migration and trusted report/court release remain unresolved.

No server, engine, deployment, dependency, workflow, Render configuration, storage backend or sign-in secret changes. Architecture/data-design and all 12 DB acceptance gates, independent insurer planes, rights/legal/authority/immutable snapshot and live-data holds remain. Full-product scope, all stages, historical then live pilots and maps-last are unchanged.

Chronology: prior ledger evidence is historical. Its session-date field is not an execution/merge timestamp; host metadata and GitHub mergedAt values are retained separately without rewriting earlier captures.
