# Notification wording approval — exact draft, never delivery

## Bounded outcome

The existing notification DRAFT workflow now binds a signed human wording approval to the exact retained content and target reference. Warnings cannot be bypassed by approving; the first recorded reviewer cannot be replaced. An independent notification-ID review panel is available within `/finding-reviews`, with no automatic claim/finding/sample linkage.

**No send/contact/delivery capability is added.** This is not a claim decision, report approval, original-source authentication, legal/consent clearance or proof of receipt. The full 34-feature product, all claim stages, prevention/recovery, manager/investigator reports and court submission, independently isolated insurer planes, historical evaluation/live pilot and maps-last hardening remain required. No payment date or hours-to-payment is inferred.

## Reproduction and controls

The initial nine signed synthetic HTTP tests failed against the old implementation (**0 PASS / 9 FAIL**). They exposed malformed draft input acceptance, absent content binding, warning-bearing text receiving approval, overwritable reviewer metadata and unsafe retained-state approval. Some failures were assertions for newly required metadata, not independent exploits. The same tests then passed after implementation; an additional summary-access regression makes ten new API tests.

| Surface | Guard and limits |
| --- | --- |
| Draft creation | Bounded claim/recipient/template references; only the existing English SMS templates; insurer name and supported plain-text template variables. Malformed/blank/object/control-character/unsupported values fail 400, not coercion or a rendering exception. This deliberately stops labelling English text as another language or channel. |
| Snapshot | `draft_sha256` derives from notification/tenant/claim/recipient/channel/template/language, exact rendered text, warning list, send-disabled flag and creation timestamp. No original-source or cryptographic signature claim. GET is no-store; summary-only roles cannot obtain full claimant-message text. |
| Approval | Signed token actor, full existing request-documents/raise-indicator permission, tenant boundary and coherent linked claim required. POST must supply `expected_draft_sha256` and `acknowledged_not_sent: true`. A stale fingerprint returns 409. Warning-bearing or needs-rewording content returns 422, including a fresh wording check when a legacy warning cache is empty. |
| Retained approval | Server records `approved_by`, `approved_at`, `approved_draft_sha256`, `approval_receipt_sha256` once, together with the current existing audit event. The receipt hash detects local metadata inconsistency; it is not a signature or tamper-proof custody. Same actor with a fresh request key receives the original matching receipt without another approval event. Different actor returns 409; there is no replacement/revoke/edit action in this increment. |
| Legacy/malformed state | Missing/inconsistent approval fields, altered content/target, invalid status or delivery flags and orphaned claims fail closed on a new approval. Old approvals are not backfilled, repaired or inferred. GET reports `approval_integrity` as `not_recorded`, `recorded_metadata_matches` or `review_required`; malformed drafts can have a null fingerprint. It does not certify the complete claim or repair arbitrary corrupt stores. |
| UI | Explicit signed read, exact wording/claim/recipient/fingerprint shown, separate not-sent acknowledgement, then wording-only POST. No sample fallback, automatic approval, send, edit, recipient contact, or Finance action. Errors remove the old snapshot; ID/view-role changes discard cached and pending results. Changed signed session during a request cannot expose the former session response. |

### API compatibility

Approval bodies previously ignored are now required to contain the fingerprint and acknowledgement. Unsigned/sample approval now returns 401. The current legacy investigator caller only creates drafts; it did not call approval. Existing signed permission roles are unchanged, not broadened by view-role selection. OpenAPI summaries now reflect the actual route permissions and body requirement; this is not a complete machine-validated request schema.

Example after reading the current draft (a distinct Idempotency-Key is still required):

```json
{"expected_draft_sha256":"<the exact current 64-character lowercase SHA-256>","acknowledged_not_sent":true}
```

Existing successful same-key scoped HTTP replay remains a **historical receipt**, not current permission or a new approval. It may return an older snapshot without rerunning guards; it does not modify the draft or contact anyone. Read GET for the current draft. Do not clear receipts or change keys to escape a rejected transition.

The existing English substring wording checker is incomplete: it is not comprehensive factual, multilingual, regulatory, discrimination, tone or legal validation. Neutral-looking text can still be wrong. Insurer-authorised human review remains essential. This does not add missing editing/corrected-draft lineage, approval revocation, recipient identity/permission verification or a complete communications lifecycle.

## Executed evidence

Exact commands, exit codes, input/protected hashes and log digests are in [notification-approval-evidence.json](notification-approval-evidence.json).

- Final focused regression: **113 PASS**, including ten new signed HTTP/temp-snapshot tests, existing workspace/review/active-review/replay/persistence tests, parser/static component tests and unchanged inventory contracts.
- Targeted Chromium: **37 PASS**, including eight new wording-panel tests and the 29 standing worksheet/review/preflight/recovery checks. Response fixtures prove client behaviour, not signed server authority. An initial browser run had **34 PASS / 1 FAIL** because a new test looked for a non-existent view-role selector; the corrected isolated prop-lifecycle probe retains the role-round-trip assertion.
- Full synthetic diagnostic `.cache/test-baseline-d7sKNe/summary.json`: **exit 2, BLOCKED**. Unit **956 PASS / 1 existing media-model SKIP / 0 FAIL**, components **57 PASS**, acceptance **38 PASS / 6 invariants**. Typecheck, ESLint, licence inventory, non-strict provenance, wording, build, static lock and E2E collection pass. Strict provenance retains **28 open items**; no release pass is claimed.
- Earlier full diagnostic `.cache/test-baseline-lYNMXC`: one source-review inventory hash failure before additive re-review; corrected, not waived. Earlier direct typecheck without the repository's required stack setting overflowed; the configured `--stack-size=8000` command and final full diagnostic pass.
- Actual full-server signed HTTP probe: first neutral approval 200; later reviewer 409; original actor fresh-key retry retains metadata with unchanged approval audit; warning-bearing approval 422; send-disabled remains true; preview-host route 200. Explicit fictional setup writes only, no production services.
- Actual Chromium + full server, **no response stubs**: signed fictional draft read and explicit acknowledgement/approval display the server's original actor and not-sent receipt; read performs no v1 writes, the sole UI v1 POST is wording approval, and no page errors occur. A local screenshot was visually checked. This is not legal, insurer or release acceptance.

Tests use Node 24, isolated synthetic/rules-only scratch environments, scheduler off and unavailable held model/media paths. Local preview setup uses fictional accounts/claims only. Inherited non-v1 page analytics are not a zero-total-side-effects claim. Session date is 2026-11-29; differing host timestamps are captured as metadata only. Exact publication-head CI and bounded engineering review are required before merge; their final results belong in the PR record rather than a circular pre-commit capture.

## Remaining holds and rollback

Only optional fields in the current local notification JSON/map record are added. No production schema, migration, canonical persistence, authentication/RBAC matrix, release policy, dependencies, workflows, DNS, secrets, live import or deployment changes. Additive source review leaves all **12 production database acceptance requirements NOT_ACCEPTED**. JSON finish-hook acknowledgement, disk-write/crash/lost-update, multi-process concurrency, arbitrary snapshot tampering, complete privileged/denial audit, purpose/portfolio entitlement and backup/restore risks remain. Concurrent-review testing proves only the current synchronous Node process, not independent workers or database atomicity.

Architecture/data-design acceptance; source/licence/processing authority for the exact insurer/environment/purpose; independent insurer data planes; Finance two-person controls; legally reviewed communications and adverse-action/appeal transitions; reports/court-package acceptance and final release remain open. Wording approval never clears any of them.

Rollback is a reviewed code/tests/UI/additive-inventory/evidence revert in synthetic engineering, not a data rollback or permission to erase approvals. Retain recorded history and receipts; no backfill or old snapshot restore. Reverting the server guard restores the documented approval bypasses and is not a safe live fallback. Prefer a history-preserving forward fix.
