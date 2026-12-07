# Manager local handoff acknowledgment

## Defect and bounded change

The manager handoff button used to update the displayed history, clear the note and report “Handed off” before a browser write whose exception was swallowed. Denied/malformed history reads could become editable empty history or fail rendering. A note also followed manual claim selection and automatic decision-queue advancement into another claim.

`ManagerHandoff.tsx` now owns the existing constant handoff key and unchanged `{claim_ref,note,at}` array schema. Missing key means no local records. Invalid JSON, non-array or wrong-typed/missing structural fields, and denied reads show a fixed warning and block handoff recording without writing/replacing the original bytes. Shape checking does not authenticate the note, author, claim or timestamp.

A save validates the intent, serializes and writes it, then requires exact same-key readback before advancing the displayed history or clearing the draft/confirmation. A thrown setter, silent no-op, mismatch or denied readback latches recording for the mounted manager context. The acknowledged list and active form note remain; stored bytes may already have changed. No rollback, guessed repair or automatic retry. Preserve/reconcile original records before retrying. No private browser exception text is shown.

The handoff form is keyed by selected claim reference, separately from the decision form, so its note and confirmation cannot silently follow another claim. Switching claims or leaving the area discards an unsaved draft; this is not durable draft storage. The history/list/governance wording now identifies local records as **not delivered**. Even a successful write assigns no recipient, notifies no colleague and sends nothing outside the browser.

A handoff storage hold blocks handoff recording only, not unrelated decision/money writes. Existing decision/ledger holds also disable the handoff button. Decision/ledger hooks and financial predicates are unchanged. No cross-key atomicity, cross-tab CAS, trusted assignment or authorisation is introduced.

## Executed verification

- Seven initial browser acceptance cases against the previous built app all failed: three write modes lost the note, read/malformed cases lacked the required fail-closed warning, manual claim change retained the old note, and the healthy case lacked the newly required explicit local-only acknowledgment. The latter is a copy/acknowledgment acceptance gap, not evidence that healthy storage failed. No import/tool failures counted as defect reproduction. The automatic-queue case was added afterward.
- **15 new interactive component tests** cover thrown/dropped/uncertain/mismatched writes, seven malformed shapes, denied read, missing/retained healthy histories and claim-keyed draft reset. Byte preservation or possible changed bytes, unchanged acknowledged history, private error redaction, failure latch and healthy draft reset checked. Combined handoff/decision/ledger/form selection: **55 pass**.
- **Eight new configured Playwright cases** exercise the actual manager integration: three failure outcomes, denied/malformed read, healthy local save/governance history, manual selection and automatic decision-queue draft isolation. Combined with the preceding 12 decision/ledger cases: **20 pass / 0 fail** against the baseline-built app.
- Broad cross-layer selection: **611 pass / 0 fail / 0 skip**.
- Full baseline: **1,373 unit pass / 1 existing media skip / 0 fail; 155 component pass**; synthetic acceptance, typecheck, ESLint, licences, non-strict provenance, wording, build, static lock and browser collection pass. Strict provenance remains BLOCKED; overall baseline exit 2 is not release approval.
- Browser diagnostics use the existing scratch Chromium/libraries and fresh baselineEnvironment. Production mode is solely for the local diagnostic server serving the built bundle to avoid the occupied dev HMR port. No new binary download/install, remote model/portal/provider or deployed target. Existing preview untouched. This does not prove owner download access or browser provenance clearance.
- Persistence inventory adds the direct helper signal and reviewed source hashes; shipment manifest refresh remains expected BLOCKED. Structured evidence pins source/protected/log identities and full baseline results. Exact-head CI and implementing-agent review are recorded on the PR before engineering merge.

## Open scope and holds

This is browser-local acknowledgment, not durable delivery, an assigned colleague queue, immutable audit history, authentication, authority, concurrency control, backup/restore or canonical storage. Global browser-key/tenant/content scope, cross-tab stale writers, costs/preferences and other stores remain unresolved. Actual team delivery still needs the agreed authority, scope and persistence design; this fix does not substitute a local note for that workflow.

No server/engine/release-guard/dependency/workflow/Render/configuration/storage-backend/sign-in-secret changes. Architecture/data-design, all 12 DB gates, rights/legal/Finance/authority/immutable snapshots/court/independent insurer planes/live-data release holds remain unchanged. Full product scope, all stages, historical then live pilots and maps-last remain required.
