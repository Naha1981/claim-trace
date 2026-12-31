# ClaimTrace — Prioritised Defect Register

_Date: 2026-12-24 · Severities: P0 critical release blocker · P1 high ·
P2 medium · P3 enhancement/debt. Status reflects verification this pass._

| ID | Sev | Title | Status / evidence |
|---|---|---|---|
| CT-UX-006 | ~~P0~~ → closed | Evidence Vault cross-claim misbinding (wrong-claim association, free-text fallback, hardcoded synthetic refs, identifier disagreement) | **Remediated upstream; verified live this pass.** Exact-match workspace guard + tenant check + ingest mismatch refusal + server-side write gate; synthetic probe matrix all-pass; new HTTP regression test (`server/evidenceBindingE2E.test.ts`), mutation-checked. Residuals split to CT-UX-006a/b/c below. |
| CT-UX-006a | P2 | `store.appendEvidence` trusts caller-supplied `case_ref` (no defence-in-depth binding validation for internal callers; hosted executor binds hardcoded `SYN-RC-004` bypassing the HTTP guard) | Open. Smallest fix sketch: namespace-aware assertion in store (claim refs must exist in book *or* be policy refs *or* be on an explicit synthetic allowlist constant) + unit tests. No behaviour changed this pass. |
| CT-UX-006b | P3 | Ingest mismatch check uses only the first extracted reference → spurious 422 when a document mentions a policy ref before its claim ref (fail-closed friction) | Open. Fix sketch: pass when *any* extracted ref equals the selected claim (case-insensitive); update source-pin test accordingly. |
| CT-UX-006c | P3 | Vault case filter lists policy-bound consent items as pseudo-cases (options from every distinct `case_ref`) | Open. Fix sketch: label/split namespaces in the filter (claims vs policies). |
| CT-SEC-001 | P2 | Transitive `minimatch` moderate advisories (GHSA-69rp-mmxg-f33g family) remain after non-force `npm audit fix` | Open. Owner decision: explicit upgrade (check build/test impact), Dependabot already configured. |
| CT-SEC-002 | ~~P1~~ → closed | `ws` high-severity DoS advisories (GHSA-rx28-c24h-x234 et al.) in production tree | **Fixed this pass** via `npm audit fix` (lockfile only). Re-audit: high count 0. |
| CT-ARC-001 | P3 | `server.ts` composition root (~2,079 lines, ~111 registrations) concentrates change risk | Open. Incremental decomposition only when touched; no big-bang refactor. |
| CT-ARC-002 | P3 | Delivery manifests hash-coupled to source text; regeneration ritual required on any wording change | Open (documented process mitigates). Consider content-scoped hashing when next touching the tooling. |
| CT-UX-007 | P3 | Hosted synthetic seal does not verify `SYN-RC-004` exists in the sealing workspace (orphan items possible) | Open; part of CT-UX-006a fix sketch (synthetic allowlist + existence warning). |

## Closed this pass

- **CT-UX-006 regression coverage**: HTTP-level binding test added and
  mutation-verified (see `ct-ux-006-evidence-vault.md`).
- **CT-SEC-002**: `ws` advisories fixed; production audit now shows
  0 critical / 0 high / 2 moderate.

## Explicitly not found

- No open P0 or P1 defects confirmed in this pass's scope.
- No hardcoded secrets in non-test source (pattern grep).
- No frontend/backend evidence-identifier disagreement: binding, filtering
  and download all key on exact `case_ref` / `evidence_id` values.
- `SYN-` prefix handling is PII-mask exemption only; sample status is
  provenance-derived, never ref-string-derived.

## Recommended next steps (owner-ordered)

1. Decide the `minimatch` upgrade (CT-SEC-001) and let Dependabot carry it.
2. Implement CT-UX-006a store-level binding assertion (small, tested).
3. Batch the two P3 UX frictions (CT-UX-006b/c) with CT-UX-006a.
4. Schedule a full multi-agent security audit (Cloudflare harness, outside
   this sandbox) before any production insurer exposure; maintain the
   planning trio and this register as living documents.
