# ClaimTrace — Prioritised Defect Register

_Date: 2026-12-24 · Severities: P0 critical release blocker · P1 high ·
P2 medium · P3 enhancement/debt. Status reflects verification this pass._

| ID | Sev | Title | Status / evidence |
|---|---|---|---|
| CT-UX-006 | ~~P0~~ → closed | Evidence Vault cross-claim misbinding (wrong-claim association, free-text fallback, hardcoded synthetic refs, identifier disagreement) | **Remediated upstream; verified live this pass.** Exact-match workspace guard + tenant check + ingest mismatch refusal + server-side write gate; synthetic probe matrix all-pass; new HTTP regression test (`server/evidenceBindingE2E.test.ts`), mutation-checked. Residuals split to CT-UX-006a/b/c below. |
| CT-UX-006a | P2 | `store.appendEvidence` trusts caller-supplied `case_ref` (no defence-in-depth binding validation for internal callers; hosted executor binds hardcoded `SYN-RC-004` bypassing the HTTP guard) | **Closed (Phase 2).** Store-level `classifyEvidenceBinding` guard in `appendEvidence`; sealed + audited `binding_kind`. Follow-up integrity gap registered as CT-UX-006d below. |
| CT-UX-006d | P2 | `binding_kind` sealed in memory and audit detail but **not persisted in PostgreSQL and not covered by the evidence chain hash** (found in owner review of Phase 2): a relabel after sealing was invisible to `verifyEvidenceChain`, and after restart the kind existed only as a re-derivation from the books | **Fixed (Phase 2.1); CI PostgreSQL 16/17 green (run 52952000574).** Migration `022_evidence_binding_kind.sql` (nullable column + CHECK `claim|policy|synthetic`), INSERT/SELECT wiring through the store lifecycle; chain hash v2 canonical form covers `binding_kind` for newly sealed records, dual-form verification keeps legacy (v1) and Phase-2-window records verifiable — **no historical evidence rehashed**. Local real-engine proof: claim/policy/synthetic survive store restart from PostgreSQL with chain + audit agreement; legacy NULL rows still verify. Committed regression test `server/evidenceBindingPg.test.ts` (column, CHECK refusal, append-only UPDATE refusal, restart round-trip, audit/display agreement) runs in the CI postgres-integration job on PostgreSQL 16 and 17; hash-level tamper tests in `vaultBinding.test.ts`. Bounded residual: dual-form acceptance means adding a kind to a legacy no-kind record is not hash-detectable (identical shape to a genuine Phase-2-window record); PostgreSQL append-only trigger is the compensating control, and Phase-2+ seals carry the kind in the audit log. |
| CT-UX-006b | P3 | Ingest mismatch check uses only the first extracted reference → spurious 422 when a document mentions a policy ref before its claim ref (fail-closed friction) | **Closed (Phase 2).** `evaluateIngestReferenceBinding` judges every extracted reference: selected claim must be the only distinct claim-like ref; policy-only documents must name the selected claim's own policy; multiple distinct claims refused as ambiguous (422 `reason: ambiguous_claim_references`). `suggested_case_ref` now prefers the first claim-like ref. HTTP-proven (policy-first 201, ambiguous 422) in `crossTenantEvidenceE2E.test.ts`. Mutation-checked. |
| CT-UX-006c | P3 | Vault case filter lists policy-bound consent items as pseudo-cases (options from every distinct `case_ref`) | **Closed (Phase 2).** Filter options and ledger rows now carry the namespace label — `Claim-linked`, `Policy-linked (consent)`, `Synthetic test evidence` (`evidenceBindingKind`/`evidenceBindingLabel`, sealed `binding_kind` preferred, workspace books as fallback). Option values and filtering unchanged; no redesign. Component test in `EvidenceVaultView.test.ts`. |
| CT-SEC-001 | P2 | Transitive `minimatch` moderate advisories (GHSA-69rp-mmxg-f33g family) remain after non-force `npm audit fix` | **Closed (Phase 2).** Tree analysis: `eslint` (a production dependency) → `@eslint/config-array`/`typescript-estree` → `minimatch@11.0.12` + `@isaacs/nonrecursive-glob-match@1.1.0`; the `exceljs` copies (3.1.5/5.1.9) are outside the advisory ranges and untouched. Non-force `npm audit fix`/`npm update` changed nothing (their ranges already allow patched releases but npm will not move transitive pins unprompted); smallest safe step applied: one scoped override `minimatch@^11.0.0 → ^11.0.31` in `package.json` (+ lockfile). Patched: minimatch 11.0.31, `@isaacs/nonrecursive-glob-match` 1.1.14. Fresh `npm ci` + `npm audit` (prod and full): **0 vulnerabilities**. No `--force`, no direct-dependency additions. |
| CT-SEC-002 | ~~P1~~ → closed | `ws` high-severity DoS advisories (GHSA-rx28-c24h-x234 et al.) in production tree | **Fixed this pass** via `npm audit fix` (lockfile only). Re-audit: high count 0. |
| CT-ARC-001 | P3 | `server.ts` composition root (~2,079 lines, ~111 registrations) concentrates change risk | Open. Incremental decomposition only when touched; no big-bang refactor. |
| CT-ARC-002 | P3 | Delivery manifests hash-coupled to source text; regeneration ritual required on any wording change | Open (documented process mitigates). Consider content-scoped hashing when next touching the tooling. |
| CT-UX-007 | P3 | Hosted synthetic seal does not verify `SYN-RC-004` exists in the sealing workspace (orphan items possible) | **Closed by CT-UX-006a design (Phase 2).** `SYN-RC-004` is a reviewed allowlisted synthetic reference: the hosted seal now declares `kind: 'synthetic'` explicitly, the item is sealed and displayed as synthetic test evidence — never as a claim — and arbitrary hardcoded synthetic refs without a declaration are refused. |

## Closed this pass

- **CT-UX-006 regression coverage**: HTTP-level binding test added and
  mutation-verified (see `ct-ux-006-evidence-vault.md`).
- **CT-SEC-002**: `ws` advisories fixed; production audit now shows
  0 critical / 0 high / 2 moderate.

## Closed in Phase 2 (defence-in-depth hardening)

- **CT-UX-006a / CT-UX-007** — store-level binding guard (see table).
- **CT-UX-006b** — multi-reference ingest evaluation (see table).
- **CT-UX-006c** — vault namespace labels (see table).
- **CT-SEC-001** — `minimatch` scoped override; audit 0/0/0/0 (see table).
- Cross-tenant evidence E2E added (`server/crossTenantEvidenceE2E.test.ts`):
  two synthetic insurer workspaces, both write paths, refusals leak nothing,
  originals tenant-scoped, both chains valid.
- Measured gates: full suite **3233 tests / 3221 pass / 0 fail / 12 skipped**;
  ci-gates **493/493**; tsc clean; ESLint clean; `npm ci` from the new
  lockfile clean; `npm audit` prod + full **0 vulnerabilities**. Both new
  guards mutation-checked (forced-open classifier and forced-ok ingest
  evaluator each fail their tests; restored green).

## Fixed in Phase 2.1 (evidence metadata integrity)

- **CT-UX-006d** — `binding_kind` persistence + chain integrity (see table).
  Migration 022 is additive and idempotent (runs on every store start via
  `CORE_STORE_MIGRATIONS`); pre-existing rows stay NULL and verify as legacy
  v1 hashes. New seals hash the v2 canonical form (`v:2` + `binding_kind`);
  verification accepts v2-or-v1 for kind-bearing records and v1-only for
  legacy records, so no history was invalidated or silently rehashed.
  Rollback: an older binary against a migrated database inserts NULL kinds
  (explicit column list) and still verifies — the column is inert to it.
- Evidence this pass: `vaultBinding.test.ts` (alter/remove kind invalidates a
  v2 seal; hand-computed legacy v1 verifies bit-for-bit; Phase-2-window
  record verifies; mixed legacy+v2 chain verifies);
  `server/evidenceBindingPg.test.ts` for PostgreSQL 16/17 CI; local
  real-engine restart proof (PGlite harness, temp-only, not shipped): kinds
  `claim/policy/synthetic` restored after restart, chain valid, audit
  `binding_kind` agrees, 6 legacy seed rows remain kind-less and verifiable.
  Measured: full suite **3237/3224/0/13** (PG test skipped locally by
  design), ci-gates **493/493** after manifest refresh, tsc clean,
  ESLint 0 errors, `npm audit` 0. **Closed on CI evidence:** PR #188
  run 52952000574 — test, mock-data and postgres-integration (16 and 17,
  including `evidenceBindingPg.test.ts`) all pass. Attempt 1 failed only
  at `npm ci` in the test job (transient registry error; both PG jobs
  installed the same lockfile successfully); attempt 2 fully green.

## Explicitly not found

- No open P0 or P1 defects confirmed in this pass's scope.
- No hardcoded secrets in non-test source (pattern grep).
- No frontend/backend evidence-identifier disagreement: binding, filtering
  and download all key on exact `case_ref` / `evidence_id` values.
- `SYN-` prefix handling is PII-mask exemption only; sample status is
  provenance-derived, never ref-string-derived.

## Recommended next steps (owner-ordered)

1. Schedule a full multi-agent security audit (Cloudflare harness, outside
   this sandbox) before any production insurer exposure; maintain the
   planning trio and this register as living documents.
2. Consider moving `eslint`/`@firebase/eslint-plugin-security-rules` from
   production dependencies to devDependencies (they pull the lint toolchain
   into the production tree); separate change, verify deploy scripts first.
3. Remaining open debt: CT-ARC-001 (`server.ts` size), CT-ARC-002 (manifest
   hash coupling) — incremental only, when touched.
