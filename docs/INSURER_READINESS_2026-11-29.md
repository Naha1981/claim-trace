# ClaimTrace: insurer readiness and implemented fixes

**Assessment date:** 29 November 2026  
**Working branch:** `arena/d4ca1e25-claim-trace`  
**Starting revision:** `ed1f99b597689f77d098717879f138ad3ed05157`  
**Release decision: NO-GO for live multi-insurer claims. Synthetic evaluation only.**

This is an engineering assessment and implementation record, not a security certification, legal opinion, insurer approval or Finance acceptance. Passing software tests does not prove commercial value or POPIA compliance. No live records, external verification, bank receipt, recovered value or customer approval were fabricated.

## What has actually changed

| Area | Implemented | Important boundary |
|---|---|---|
| Historical upload | Existing `/leakage` page now includes resumable CSV / XLSX / flat JSON audit upload. Sequential 2 MiB binary chunks, 250 MiB/file, 150,000 source records, source-byte storage, per-chunk hashes, idempotent retries and conflicting-byte rejection. | Synthetic-only, one application instance; no SFTP service or arbitrary custom mapping UI was added. |
| Execution | Local background worker analyses the complete assembled file, including matches across byte chunks. Saved interrupted jobs can be retried after restart. A 120-second worker deadline and 768 MiB old-generation limit constrain execution. | One worker at a time; this is not a distributed queue or an HA service. Limits may reject complex jobs even below the byte/row ceiling. |
| Source accounting | Identical mapped export rows remain as evidence with duplicate markers; exclusions are counted with reasons. Original uploaded bytes are downloadable from the audit job. Payment reference/date/run/amount aliases are recognised. | Source totals are supplied-row totals, not independently reconciled debits. Canonical duplicate markers compare mapped values, not every unmapped source column. Original bytes remain authoritative. |
| Parser safeguards | Impossible calendar dates, unclosed CSV quotes, repeated/empty CSV headers, excess CSV fields, XLSX archive-size bounds, excess workbook columns and row-limit overflow are rejected rather than silently truncated. | CSV coordinates refer to nonempty logical records, not physical lines when blank lines/multiline fields exist. XLSX evidence uses physical worksheet rows; JSON uses one-based array-record numbers. Only the selected/first populated XLSX sheet is analysed; the worker warns about other populated sheets. No all-sheet reconciliation is claimed. |
| Review engine | Removed repeated `rows.indexOf` scans and candidate-reference array membership scans. Claimant name no longer establishes household membership. Thin-file shared-account leads can use unverified claim/life aliases. Missing composite-key components no longer create spurious duplicate-key matches. | Names/aliases and unknown households do not establish identity or unrelatedness. Family representatives, administrators, multiple benefits and export errors remain legitimate explanations. |
| Priority | Adjusted relationship-signal priorities and added an illustrative peer-relative early-claim-rate rule. Findings are labelled inference; related rules are not described as independent corroboration. | Thresholds are NOT calibrated or validated on an insurer holdout. No claimed achievement of the attachment's recall/false-positive targets. |
| Money | Identical export copies/repeated payment references are excluded from flagged/candidate financial aggregation. Repeat-payment candidate value requires distinct supplied payment references. Resumable audits hold missing/unknown payment status pending. | Different transaction references can still describe valid benefits or instalments. Legacy quick-preview status interpretation remains less conservative. No audit automatically books protected, saved, found or recovered value, fees or decisions. |
| Reporting | Server-generated PDF and Excel review packs; stored export bytes, SHA-256 response headers, source/result hashes, candidate finding references, Excel evidence and exception worksheets; download events recorded. | Packs are **not Finance signed**. Signature blocks are blank. Bank reconciliation is explicitly not performed. Packs above 10,000 candidates/findings are refused, not silently truncated. PDF/Excel rendering still happens on the main process and needs production job isolation. |
| Tenant scope | Valid authenticated tenant overrides a visitor/reviewer cookie. Same-tenant account users share a stable derived workspace. No signed-in tenant capability cookie is minted. In-flight stores are not evicted from cache. | This is application isolation, NOT demonstrated PostgreSQL RLS or UMA portfolio permissioning. Previously per-user derived workspaces remain on disk; migration/reconciliation must precede any deployment with existing user data. |
| Account authentication | JWT algorithm/type/expiry/issued-at/claim checks; invalid account tokens fail 401 instead of becoming visitors or falling through to access codes. Identity-issued tokens bind to persisted sessions. Logout, role changes and disablement revoke those sessions. Malformed MFA signatures fail safely. Enabled MFA secret replacement is blocked. | Custom HMAC auth is not an implemented OAuth/OIDC/SSO service. Mandatory enterprise MFA, challenge replay prevention, distributed rate limiting, recovery and full session/key lifecycle still need work. Static provisioned accounts remain a separate legacy mechanism. |
| Sample authentication | Separate sample-tenant token verification stays confined to `/api/sample-tenant`; same-origin writes required. It is not accepted as an account JWT on unrelated APIs. | Sample users and synthetic Finance ledgers are not insurer identities or commercial sign-offs. |
| Model policy | Default `rules_only` blocks model prompts. Explicit fictional-data mode screens complete prompts. Operator-approved endpoint mode requires origin allowlist, model and approval reference, TLS by default, timeout and no redirects. Direct Gemini prompts are checked too. | Identifier heuristics cannot prove text is fictional or lawful. Configured approval is not POPIA/residency certification. Some older Gemini-only features refuse approved-endpoint mode rather than silently falling back. Non-model metadata/public-source integrations are not a network firewall. |
| Storage/backup | Default persistence paths use the configured data root without changing existing default filenames. Workspace signing-key creation is exclusive and permission-restricted. Added offline snapshot/verify/restore tooling and a synthetic SQLite restore regression. | Not encrypted backup, off-site storage, WORM, HA or a demonstrated insurer DR programme. Independently configured paths and externally held secrets require separate inventories and backup/escrow. |
| Runtime/SDLC | Node 24.13.0 pinned in `.nvmrc`, package engines and CI for the tested SQLite runtime. Acceptance runner closes probe HTTP connections to avoid stale pooled sockets across blocking child-test runs. | Existing ESLint warnings and frontend bundle-size warnings remain; no zero-regression promise. |

The application now refuses startup if `CLAIMTRACE_DATA_MODE` is anything other than `synthetic`. There is deliberately no environment approval string that turns these incomplete controls into a live-data release.

## Fresh verification

Commands use Node 24.13.0, installed dependencies from the lockfile, and synthetic fixtures only.

- TypeScript: `npm run lint` passed.
- Full automated suite: **574 passed, 0 failed, 0 skipped**.
- Production frontend build: passed; large-chunk and ineffective-dynamic-import warnings remain.
- ESLint: zero errors, 34 warnings at the run performed during implementation.
- Wording gate: passed, 98 files scanned. This gate is narrow, not proof all product wording is correct.
- Dependency licence gate: passed, 628 production packages scanned. Not a vulnerability assessment.
- Existing acceptance harness: **38 PASS, 0 FAIL, 0 BLOCKED; 6/6 harness invariants**. This is the repository's software map, NOT the separate commercial 50-scenario assessment or insurer release acceptance. Its descriptive names such as “Finance-ready” do not prove Finance approval.
- Browser regression selection: **45 passed, 1 failed, 1 skipped**, using the historical-audit, tenant and checks specs sequentially. Failure: the live Nominatim address test could not obtain its geocode hash; UI reported adapter unavailable. The sandbox only permits specified package/GitHub hosts, not Nominatim. This does not prove that the deployed map integration works. The skipped test is on-device speech transcription. An additional focused 11-test rerun passed after sample-token compatibility fixes; the final 5-test historical-audit/checks browser rerun also passed.
- No full-repository browser-suite pass is claimed.

### Measured historical audit

The automated HTTP integration test created a 12-month synthetic CSV with **100,000 unique source claims plus one retained exact copy**. It uploaded **8,744,619 bytes** through the chunk endpoints, ran the worker, retrieved the result, checked source SHA-256, and reconciled 100,001 received = 100,001 analysed + 0 rejected records.

A focused local run measured approximately **111 ms upload** and **2,818 ms worker + result retrieval**; worker ingest was about 1,398 ms and scoring about 1,250 ms. Another full-suite run measured about 113 ms and 2,869 ms. These are local synthetic observations, not insurer SLA, concurrent-tenant, deployment-capacity, recall or maximum-memory proof. A clean-heavy file with one planted copy is not a dense connected-ring stress test.

Separate regressions cover restart/resume, altered-chunk rejection, source/result/export integrity, cross-tenant denial on audit endpoints, forbidden role access, immutable repeated-download bytes, PDF header, workbook tabs, tenant-account cookie precedence, identity revocation and a small offline SQLite restore. A restore of the entire deployed application, external keys and infrastructure has not been demonstrated.

## Multi-insurer / UMA release blockers

| Gate | Still required before live claims | Evidence required |
|---|---|---|
| Database/RLS | Migrate all mutable domains to a coherent tenant-scoped store; transaction-local tenant context on checked-out DB connections; restrictive tenant policies and forced RLS where appropriate; runtime role must not own/bypass policies. Remove unsafe production local fallbacks and permissive DB TLS settings. | Real PostgreSQL tests under the actual non-bypass runtime role: missing/foreign context, reads/writes/deletes/exports, pool reuse, workers and concurrent tenants. No PostgreSQL instance was validated here. |
| Portfolio / UMA authority | Explicit insurer, UMA, binder/mandate, portfolio and membership/access grants. Tenant identity alone cannot establish delegated authority. Confirm what “UMA” denotes and the intended legal parties. | Authorised access matrix and signed mandate/operator contracts; cross-insurer and cross-portfolio denial tests; approved support access with expiry and audit. |
| Authentication/RBAC | Consolidate account, seeded, sample, reviewer and bootstrap mechanisms for a production boundary; verify every legacy endpoint uses authenticated actors rather than client role headers. SSO, issuer/audience, key rotation, mandatory MFA, abuse protection, invite/approval and account recovery. | Identity-provider staging tests, endpoint RBAC matrix, independent penetration test and remediation evidence. Public signup and demo routes are not enterprise onboarding. |
| Privacy/hosting | Actual hosting/provider inventory, approved regions and lawful transfer safeguards, operator/subprocessor agreements, access reviews, data minimisation, encrypted source/object storage, KMS-managed keys, retention/legal holds/deletion and incident response. | DPO/security approval and demonstrable runtime configuration, deletion and access-log tests. Region labels and identifier masking alone do not establish POPIA compliance. |
| Models/egress | Enforced infrastructure egress controls and operator-approved processing purpose, model host, logs/retention and contracts. Keep unapproved free endpoints inaccessible for real claims. | Network-level allow/deny tests and approved provider record; never treat an acknowledgement checkbox as proof of synthetic data. |
| Historical completeness | Operator-confirmed mappings, duplicate column/canonical mapping conflict resolution, source batch/portfolio reconciliation, explicit multi-sheet selection/accounting, malformed/unmapped record review, stable transaction/benefit keys and large-report workers. | Insurer-supplied source manifest: accepted + rejected + excluded = supplied records, and independent Rand-cent totals. Current CSV logical blank-row handling is not a physical-line accounting ledger. |
| Finance/outcomes | Authoritative evidence, entitlement and attribution decisions, maker/checker Finance workflow, immutable receipts, actual bank-line matching, reversal/dispute handling and independently reproduced costs, net benefit, ROI and fee basis. Link historical audit candidates to that workflow. | Named approvers, source evidence and actual bank receipts. No fees on flags, existing controls, duplicates or false positives. Verified money from this implementation exercise: **R0**. |
| Calibration/fairness | Blind ground truth separated from development, thin-file/rural/collector/multiple-cover controls, priority calibration, clean-claim speed, false positives, human disagreement and appeal review. Shared intelligence across historical and prepayment modes needs validated rule/version consistency. | Signed pilot protocol and independently measured outcomes, including the attachment's S1–S9 targets. No threshold tuning solely to achieve a fixture score. |
| Resilience/DR | Single-instance design is now enforced at start ([ADR-006](adr/ADR-006-one-server-per-data-store.md)); a distributed queue/leases is still needed to run more than one server. Also outstanding: encrypted off-site backups and external key escrow, retention, tested restore, monitoring, alert routing, RPO/RTO and incident drills. | Timed whole-service restore into an isolated environment, hash reconciliation and tenant/RBAC checks after restore, insurer-approved RPO/RTO and incident owners. |
| SDLC/release | Threat model, dependency/security scanning, reproducible build and migration rollback, staged release approvals, operational ownership and periodic access/restore reviews. | CI evidence plus independent staging/penetration/load acceptance, documented rollback and customer release sign-off. |

**Commercial conclusion:** a synthetic demonstration and evaluation workflow are substantially improved. The work is not a signed insurer pilot acceptance and not a many-insurer SaaS launch. Without independently verified outcomes and required controls, **the pilot contact would not pay for this yet.** No claim about a particular UMA's willingness to buy is made.

## Running the synthetic evaluation

```bash
# Select Node 24.13.0 first (for example using nvm).
npm ci
npm run lint
npm test
npm run build
CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm run dev
```

For a proxied development preview, set `CLAIMTRACE_DEV_HOSTS` to its exact hostname; host checks remain enabled.

Open `/leakage`, choose fictional data in the resumable section, acknowledge synthetic-only data and upload. Keep the job ID to reload the saved result in the same authorised tenant/workspace. To resume a source upload, select the identical file and reload its ID. The client replays earlier chunks to verify their hashes before appending; a different same-size file cannot silently replace the saved prefix. Browser file access failures in this new uploader do not have a local-scoring fallback. Large-file analysis is server-side.

The quick-preview section is retained for compatibility; its older request-size limits are unchanged. Use the resumable section for large historical files. The server stores audit sources/results/exports in `historical-audits.sqlite` under `NAHASHIELD_DATA_DIR` (default `.data`). Source and job access share tenant scope; there are no finer portfolio grants yet. Evaluation quotas are 20 jobs/500 MiB reserved source bytes per workspace and 200 jobs/2 GiB globally; cleanup currently requires an operator retention review.

## Offline backup / restore rehearsal (synthetic only)

1. Stop **all** application instances/workers and confirm they are stopped. The script requires an explicit offline acknowledgement but cannot prove that a remote process is stopped. It does not coordinate snapshots of a running system.
2. Inventory `NAHASHIELD_DATA_DIR`, every explicitly configured `*_DATA` path, object originals and external secret/key references. Do not assume one directory covers all deployment state. Preserve signing keys for workspace continuity; escrow authentication/encryption keys separately in an approved secret manager.
3. Use an access-restricted encrypted destination outside the repository and outside the source root. The script itself does **not** encrypt or upload backups.

```bash
node scripts/evaluation-backup.mjs snapshot /private/synthetic-data /private/backups/rehearsal-01 --offline-synthetic-only
node scripts/evaluation-backup.mjs verify /private/backups/rehearsal-01
node scripts/evaluation-backup.mjs restore /private/backups/rehearsal-01 /private/restore-test-01 --offline-synthetic-only
```

4. The restore destination must not exist. Start an isolated evaluation instance against the restored root with separately managed keys. Reconcile source/job/export hashes, identity/session behaviour, permissions and tenant access. Never overwrite a running service with an untested restore.
5. Record duration, gaps, owner and sign-off. Hash manifests detect accidental loss/corruption; they are not authenticated immutable logs and cannot defeat an attacker who can rewrite both files and manifest. This exercise is not production DR certification.
