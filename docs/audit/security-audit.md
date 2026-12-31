# ClaimTrace — Security Audit Report

_Date: 2026-12-24 · Method: single-agent adaptation of the Cloudflare
security-audit-skill workflow (unit review → finding contract → independent
re-check by test/probe where stated). The multi-agent harness form was not
available in this environment; findings below are labelled by how they were
verified. **Synthetic data only was used. This report makes no POPIA or
regulatory-compliance claim.**_

## Threat-model summary

Assets: claim records and assessments, evidence originals (highest
sensitivity), consent facts, audit trail, credentials/sessions, financial
figures. Actors: signed-in roles across investigator→executive spectrum,
tenant-bound insurer users, visitors (sample mode), and the synthetic hosted
executor. Trust boundaries: browser ↔ server (same-origin + bearer token),
server ↔ Postgres/filesystem, server ↔ external research/intake connectors.
Platform invariants honoured: read-only analysis surfaces, human approval for
material decisions, no automatic rejection/payment/claimant communication.

## Findings by area

### Authentication & authorisation — sound, server-side

- Bearer access/refresh tokens; signup requires same-origin header;
  second-admin approval gates payment-capable roles.
- RBAC matrix (`server/rbacMatrix.ts`) enforced server-side via `can()`;
  the evidence write gate (`evidenceWriteGate.ts`) was added after a Phase-2
  finding that any signed-in role could append evidence — executive/finance
  are now refused writes (403) while retaining appropriate read access.
- Originals download: desk-role set + `insurer_admin` account role, audited.
- Claim-book-excluded accounts refused audit-trail reads server-side.
- Verified this pass: investigator evidence writes succeed; admin
  (insurer_admin) evidence ingest refused 403 (pre-existing E2E).

### Claim-level access isolation & tenant separation — sound

- AsyncLocalStorage-scoped stores per workspace/tenant; every vault route
  operates on the caller's scoped store.
- Evidence binding guard: exact workspace membership or exact tenant match;
  cross-tenant refs refused (404) before append.
- Cross-tenant originals download → 404, and nothing leaks into the other
  tenant's audit log (pre-existing E2E, re-run green this pass).

### Cross-claim evidence access — see CT-UX-006 report

Write-side misbinding not reproducible; exact-match filtering read-side.
Residual defence-in-depth items registered P2/P3 (store-level trust in
`case_ref`, hosted synthetic binding, extractor friction).

### API security

- Same-origin enforcement on all non-GET/HEAD/OPTIONS requests (403
  otherwise) — observed live during probing.
- Security headers: CSP + `X-Frame-Options: SAMEORIGIN` + HSTS (HTTPS only)
  via `httpHardening.ts`; `nosniff` + `Referrer-Policy: same-origin`.
- Rate limiting: global per-user limiter plus route limiters (e.g. evidence
  reads 60/min). Validation: claim-ref format checks, length caps, strict
  base64, sizes capped at intake (10 MB), ingest (configurable MB) and
  originals (5 MB).

### File-upload & document integrity — sound

- MIME detected-vs-declared both recorded; examination-output SHA-256
  verified on sweep; binary originals hash-verified on write **and** read;
  content-addressed paths (`org-hash/sha256`) outside the public tree with
  0600 files / 0700 dirs; filenames reduced to basename with control chars
  stripped on intake; hosted path enforces PNG magic, per-entry and total
  size caps, artifact expiry/size checks.
- PII handling in ingestion: structured redaction with counts recorded;
  claim-detail masks identifiers (synthetic values exempt by prefix).

### Secrets & environment

- Pattern grep found **no hardcoded secrets** in non-test `src/`/`server/`.
- Insurer mode fails closed without verified TLS DB config, strong auth
  secret, production env and absolute data dir (`INSURER_MODE_NOT_SAFE`
  family checks at startup).
- Recommendation (standing): keep `.env`/secret handling out of the repo;
  rotation is an operational procedure, unchanged by this pass.

### Audit logging — sound

Append-only audit (DB-enforced in Postgres mode); evidence reads logged
with served hash, claim and reader; integrity sweeps logged with totals;
workbench questions logged by hash. Tamper simulation endpoints are
admin-gated in insurer mode.

### Dependencies

`npm audit` (production tree, 678 deps): initially **1 high** (`ws`
GHSA-rx28-c24h-x234 et al.) + **2 moderate** (`minimatch`
GHSA-69rp-mmxg-f33g family). Applied `npm audit fix` → **ws resolved**
(lockfile-only change, 6 lines). The `minimatch` moderates persist:
non-force fix cannot resolve them without an explicit upgrade decision.
Registered **P2** with advisories; Dependabot is already configured
(`.github/dependabot.yml`). No dependency was added by this pass.

### Session handling

Token sessions with refresh rotation (existing design); identity-middleware
enforcement (`enforceIdentitySession`) on `/api/*`; visitor/sample mode is
explicitly separated from tenant workspaces and labelled synthetic.

## Explicit non-findings / limits

- No claim of POPIA (or other regulatory) compliance is made or implied.
- This was a bounded, evidence-surface-weighted audit, not a full multi-agent
  sweep of all ~50 router modules; areas not exercised end-to-end here rely
  on the existing 3,200-test suite and CI gates, which are green at baseline.
- Penetration testing, infrastructure review and code review by a second
  human remain recommended before any production insurer exposure.

## Summary

| Severity | Count | Items |
|---|---|---|
| P0 | 0 open | CT-UX-006 historical P0 verified remediated (see its report) |
| P1 | 0 confirmed | — |
| P2 | 2 | `minimatch` transitive advisories; store-level `case_ref` defence-in-depth |
| P3 | 3 | extractor first-ref friction; vault filter policy pseudo-cases; hosted seal without workspace-existence check for SYN-RC-004 |


## Phase 2 addendum (2026-12-24)

- **CT-SEC-001 closed.** Produced-tree analysis pinned the flagged copies to
  `eslint` (a production dependency) → `@eslint/config-array` /
  `typescript-estree` → `minimatch@11.0.12` and
  `@isaacs/nonrecursive-glob-match@1.1.0`; the `exceljs` copies at 3.1.5 /
  5.1.9 sit outside every advisory range and were left alone. Applied the
  smallest safe upgrade: a single version-scoped override
  (`minimatch@^11.0.0 → ^11.0.31`) in `package.json` plus the lockfile
  refresh (minimatch 11.0.31, nonrecursive-glob-match 1.1.14). No `--force`,
  no new direct dependencies. Fresh `npm ci` then `npm audit` — production
  and full trees: **0 vulnerabilities**. Optional follow-up (registered):
  move the lint toolchain out of production dependencies.
- **CT-UX-006a/b/c closed** — see the CT-UX-006 report §7. The evidence
  store now refuses orphan/undeclared bindings itself, ingest judges all
  extracted references fail-closed, and the vault labels namespaces.
- Re-measured gates: full suite 3233 tests / 3221 pass / 0 fail / 12
  skipped; ci-gates 493/493; tsc and ESLint clean. The summary table below
  is superseded for P2/P3 rows by the defect register's Phase-2 section.
