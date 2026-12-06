# Legacy file-mirror restore integrity

## Delivered engineering change

**Follow-on:** [verified PostgreSQL transport/startup hardening](POSTGRES-TRANSPORT-HARDENING.md) now removes the disabled verification options and refuses configured-DB startup failure instead of continuing locally. The startup/TLS limitations below record this earlier increment; group/crash restore and production acceptance remain open.

The existing optional `server/durableMirror.ts` restore path now verifies stored bytes against SHA-256 **before changing any local files**. This is a runtime fix, not just a design checker. It does not implement the proposed canonical database or approve shipment.

Before this change, boot restoration wrote each row directly to its destination and used the stored digest only as a sync memo. A later corrupt row could therefore be written after earlier local files had already been replaced. A failed DB read also left `durableStatus().connected` true because the client was published before restore succeeded.

The first 18 regression/control cases reproduced the problems: **1 PASS / 17 FAIL**. Final focused evidence includes the expanded integrity suite, existing mirror tests and persistence/readiness checks. See [execution evidence](durable-restore-integrity-evidence.json).

## Runtime behavior

1. Refuse repeated/concurrent initialization instead of replacing an active client or sync memo.
2. Query the selected namespace using the existing parameterized query. Keep the candidate client private until restore succeeds.
3. Preflight the entire selected result before creating a directory or writing a file:
   - Require exact namespace prefix and canonical relative paths; reject traversal, absolute/empty components, backslashes, NULs, duplicate paths, `.tmp` destinations and file/directory collisions.
   - Inspect existing root ancestry, directories and destinations with `lstat`; refuse symlinks and incompatible filesystem entries.
   - Require PostgreSQL bytea as a Buffer and a lowercase 64-character SHA-256. Copy and hash the bytes; reject malformed digests or mismatch.
   - Return fixed validation errors without including stored paths, file contents, digest values or connection URLs.
4. Replace each destination via an exclusive, mode-0600 same-directory temporary file and rename. Close the descriptor and clean up only staging files created by this attempt. A failed exclusive open must not delete somebody else's file.
5. Publish the client and verified sync memo only after all replacements succeed. Failure leaves the mirror disconnected and `flushDurableFiles()` inert; an internally created pool is closed on failure. The caller owns an injected test client.

A validation rejection leaves **all** local files unchanged, even if a valid row precedes the bad row. The existing path-traversal test now requires explicit restore rejection rather than silently ignoring the row. Successful binary and empty-file restores remain byte-for-byte correct and the next flush does not rewrite unchanged bytes. No synthetic fixture was rehashed to hide corrupt bytes.

The inaccurate comment claiming a redeploy/restart "loses nothing" was removed.

## Boundaries — not complete backup/disaster recovery

- SHA-256 detects accidental byte/digest mismatch, **not authenticity**: a malicious writer able to change both can still manufacture a match. No trusted signed snapshot manifest was added.
- Preflight-before-write is not whole-directory transactional restore. Each rename is atomic, but an IO failure on a later file can leave earlier verified files replaced. No group rollback, journal, fsync, crash/power-loss or cross-process concurrency guarantee is claimed.
- Symlink checks are startup preflight, not protection against a hostile process swapping directories concurrently. No filesystem lock or sandbox isolation has been added.
- The existing synthetic server startup catches restore errors and may continue locally without starting the mirror. This increment does not make that behavior production fail-closed or canonical. A partially completed IO restore still requires operator investigation; do not treat disconnect as recovery proof.
- Namespace sanitization/collision policy, periodic mutable-directory copying, deletion propagation, SQLite/WAL consistency, secret-bearing-file allowlisting, backup retention, encrypted/separate-plane storage, capacity limits and independent restore drills remain open.
- Existing mirror/core TLS peer-verification risks remain explicitly open. No DB URL, secret, CA, provider resource or deployment configuration was read or changed. No real PostgreSQL connection/migration was made in this increment.
- Proposed architecture/schema and production persistence remain unapproved. All twelve production database gates remain `NOT_ACCEPTED`; no legacy mirror test substitutes for PostgreSQL independent-connection/RLS/transaction/restore evidence.

## Verification and delivery

Tests use synthetic bytes, temporary directories and a query stand-in; they exercise actual filesystem preflight/replacement behavior, not a real DB/provider. Fault injection covers digest mismatch, malformed metadata, late corrupt rows, malformed/foreign/duplicate/colliding paths, symlink parents/root/destination, non-bytea input, binary/empty content, query failure, concurrent/repeated initialization, failed rename and exclusive staging collision. Test temporary roots are removed.

Final focused checks: **39 PASS / 0 FAIL / 0 SKIP**, including **23 new integrity cases** and the two existing mirror cases. Reviewed full diagnostic `.cache/test-baseline-dXvuCs/summary.json`: **exit 2 / BLOCKED**, **1019 unit PASS / 1 existing media SKIP / 0 FAIL**, **57 component PASS**, **38 synthetic acceptance PASS / 6 invariants**. Typecheck, ESLint, licence, non-strict provenance, wording, build, static lock and E2E collection pass. Strict provenance retains **28 open reviews**. The first full run (`WCGgLU`) caught an implicit-any type error in the new path validation; an explicit string annotation fixed it and the entire diagnostic was repeated. No failing check was waived.

Full diagnostic results, focused totals, source hashes and protected holds are retained in the evidence JSON. Exact-head CI (including configured synthetic Playwright) and bounded engineering review are required before merge. No local full product browser run, real-data processing, source/bank/payment/contact/filing or deployment is implied.

The persistence inventory records old/new source hashes, updated risk anchors and the **partial** R07 remediation, while keeping R07 unresolved for the remaining backup contract. The read-only shipment snapshot is refreshed only for the changed inventory hash; counters, statuses, design holds and null completion percentages are unchanged.

Rollback is a code/test/documentation revert, not a database migration. It would remove integrity protection and restore the misleading connected-on-failure behavior; prefer a forward fix. Never alter stored digests merely to make failing backups pass; preserve originals and investigate/recover from independently verified sources.

Prepared 2026-11-29. All 34 features, all claim stages, prevention/recovery, manager/investigator reports, counsel-reviewed court package, independent insurer planes, six-month historical evaluation followed by six-month live pilot, maps hardened last, and rights/processing/Finance/legal/release gates remain required. This increment is not full-product acceptance or permission to deploy.
