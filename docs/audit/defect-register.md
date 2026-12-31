# ClaimTrace — Prioritised Defect Register

_Date: 2026-12-24 · Severities: P0 critical release blocker · P1 high ·
P2 medium · P3 enhancement/debt. Status reflects verification this pass._

| ID | Sev | Title | Status / evidence |
|---|---|---|---|
| CT-UX-006 | ~~P0~~ → closed | Evidence Vault cross-claim misbinding (wrong-claim association, free-text fallback, hardcoded synthetic refs, identifier disagreement) | **Remediated upstream; verified live this pass.** Exact-match workspace guard + tenant check + ingest mismatch refusal + server-side write gate; synthetic probe matrix all-pass; new HTTP regression test (`server/evidenceBindingE2E.test.ts`), mutation-checked. Residuals split to CT-UX-006a/b/c below. |
| CT-UX-006a | P2 | `store.appendEvidence` trusts caller-supplied `case_ref` (no defence-in-depth binding validation for internal callers; hosted executor binds hardcoded `SYN-RC-004` bypassing the HTTP guard) | Open. Smallest fix sketch: namespace-aware assertion in store (claim refs must exist in book *or* be policy refs *or* be on an explicit synthetic allowlist constant) + unit tests. No behaviour changed this pass. |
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
