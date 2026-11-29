# New enterprise workspaces on the existing app

Date: 2026-11-29. Additive implementation on `arena/4ac04c10-claim-trace`; this does not merge or replace `main`.

## New functionality

| Route | Implemented behavior |
| --- | --- |
| `/risk-radar` | Searchable/filterable source-linked claim signals, explicit AVS verification gaps, provider clusters, keyboard-dismissable provider inspector with focus return, and deep links to the selected claim's existing evidence workspace. Counts are not calibrated fraud scores. |
| `/inquiries` | Source-linked WhatsApp/email/internal inquiry drafts, editing, durable saving, status filters, independent content review, JSON and marked PDF export. No messages are sent. |
| `/bank-reconciliation` | Two-file CSV import for statement receipts and expected receipts; strict dates/currency/IDs; exact reference-and-cents match proposals; ambiguous/no-match exceptions; duplicate statement/line rejection; source digests; durable batches and matching-pack export. No ledger amount or reconciliation flag is changed. |
| `/legal-escalation` | Editable proceeds/bonds/arrears/cost assumptions, exact-cent net scenario including negative results, source-linked counsel review packs, draft lifecycle and exports. No ownership verification, guaranteed recovery or legal process is implied. |
| `/dispatch` | Manifest editor from accessible, independently reviewed source documents. The server binds the source ID, revision and content hash; a made-up or unreviewed reference is rejected. Content can be independently reviewed; delivery readiness fails explicitly while no provider is configured. |
| `/finance` | Editable contract line items, integer quantities, exact-cent prices and explicit tax assumption; deterministic subtotal/tax/total arithmetic; saved invoice drafts, content review and marked PDF export. No assumed fee rate, issued tax invoice, payment or posting. |
| `/document-studio` | Board snapshots derived from the current sample ledger with source entry IDs and measurement boundaries; claim briefing templates; saved editable documents, review workflow and marked draft PDF/JSON export. |

All seven routes join the existing grouped navigation, command search, theme system and responsive shell. The existing application routes and original approval mechanisms remain. These are new workspaces, not labels pointing to existing unrelated screens.

## Draft and review behavior

- `draft` → `pending_review` → `reviewed` or `changes_requested`.
- Only the author may revise/submit a signed-in draft. Pending and reviewed content is locked; create a new draft for a new approved artifact.
- Review requires a verified named principal, an allowed content-review role, a different person from the author/last updater and a reason. Caller-supplied actor/tenant/status/review fields cannot create authority.
- Revisions use optimistic version checks. Stale writes fail with HTTP 409; approval records are tied to the content hash, not just a title.
- `reviewed` means **content review only**. It does not approve a claim decision, legal escalation, disclosure, sending or payment. Existing adjudication/recovery approvals are separate and unchanged.
- External delivery is disabled. `/drafts/:id/send` returns a blocked result, even for reviewed content. No provider credentials or outbound transport were added.
- Outbound inquiry/dispatch wording is checked using the existing restricted-terminology linter before saving. This is not a legal compliance certification.

## API and persistence

New server router: `server/enterpriseOperations.ts`, mounted at `/api/enterprise` after the existing identity/workspace middleware.

- `GET /state`: role-filtered draft/batch register, filtered review history, stored-chain integrity check and truthful provider status.
- `POST /drafts`: validate and save a draft; all totals, authorship and source binding are server-derived.
- `POST /drafts/:id/revise`, `/submit`, `/review`, `/send`: version-checked actions; mutations require an idempotency key.
- `POST /bank-imports`: atomic bounded CSV import and matching proposals.

Data and successful-request replays use the existing transactional `DurableApiState` implementation in **`NAHASHIELD_DATA_DIR/enterprise-operations.sqlite`**. The namespace is new and does not overwrite legacy workspace/recovery data. Tenant authority comes from a verified account or server-issued isolated sample workspace, never `x-tenant-id` or role headers. Bootstrap access codes are not accepted as named review authority.

The existing whole-data-root backup script includes this SQLite file automatically. Keep it and its WAL on the private persistent disk, stop the app for cross-store-consistent backup, and apply the existing encrypted-backup/operator controls. This remains a single-instance synthetic/evaluation application, not an approved live-data deployment. No schema changes to the existing PostgreSQL or legacy ledger were made.

Browser mutation retries reuse their request key after an uncertain outcome while the editor remains mounted. Reload/check stored state before retrying after a full page close; this is not a durable offline outbox.

Bank CSVs use exactly `line_id,date,reference,amount`, ISO dates, positive decimal rand amounts, globally stable statement line IDs and at most 500 rows per input. Statement and expected-input SHA-256 values refer to the exact submitted strings; the stored batch contains parsed records, **not a retained original bank file**. Digests are integrity identifiers, not bank provenance verification. Reused expected receipt IDs across batches are ambiguous rather than proposed twice. No automatic reconciliation endpoint was introduced.

Draft PDFs and JSON matching packs are generated locally from saved records. They remain marked drafts; a PDF export is not an external dispatch or independently certified financial statement. Creation/revision/review/import actions have a stored hash-linked event trail; client-side downloads do not create delivery receipts or an independent access-audit certification.

## Verification

Final Node 24.13.0 `npm run check`:

- TypeScript passed.
- ESLint: zero errors; eight pre-existing warnings outside these changes.
- npm audit: zero reported vulnerabilities.
- Engine/server/tool/workflow suite: **384 passed**.
- Production build passed (existing large-chunk advisory remains).
- Browser suite: **73 passed**. This includes all 27 current primary routes at 1440px and 390px, refresh/runtime checks, the original acceptance flows, the shell checks, six new business workflows, light/dark responsive capture checks and a lost-response retry test.

New tests cover exact-cent arithmetic/formatting, malformed CSVs, ambiguous matches, immutable source binding, restart persistence, replay conflicts, stale versions, role/tenant isolation, spoofed authorship, independent review, blocked sending, duplicate imports and unchanged legacy ledger balances. The browser PDF check verifies that a file downloads; it is not an independent legal/accessibility validation of the PDF.

Desktop light and mobile dark screenshots of new workspaces were reviewed. Browser artifacts remain ignored, not committed as application assets.

## Boundaries and remaining design scope

This delivers seven previously absent functional workspaces on top of the shell/Executive Board work. It is not a claim that every detail of all 21 supplied HTML designs is complete or pixel-identical. Live bank feeds, WhatsApp/email providers, legal filing services, actual professional-register checks, geocoding/residency guarantees, certified signatures, real invoice issuance and payment execution remain unconfigured/unverified. No timer-based fake success states were copied.

Only synthetic data was used. No external messages, payments, claim adjudication, hosting purchases, DNS changes or production deployments were performed. The earlier release archive predates these features and must not be mistaken for this revision. PR #1 remains open; the previously reported conflicts with newer `main` work are separate from this additive implementation and were not silently discarded or resolved by replacing either side.
