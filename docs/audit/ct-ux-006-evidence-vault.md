# CT-UX-006 — Evidence Vault Cross-Claim Misbinding: Investigation & Remediation Report

_Date: 2026-12-24 · Status: **verified remediated on current code; regression-pinned this pass** ·
Classification history: P0 (release blocker, previously identified) → closed with residuals below._

## 1. Allegations investigated

Whether evidence can be associated with the wrong claim; whether claim
references are resolved correctly; whether free-text fallbacks can misidentify
records; whether synthetic case references are hardcoded; whether evidence
records maintain correct claim ownership; whether frontend/backend agree on
identifiers; whether build identifiers are consistent.

## 2. How binding works today (traced)

**Write paths (HTTP).**
`POST /api/vault/evidence` and `POST /api/vault/ingest` both, in order:
(1) `refuseOutsideClaimBook` — account roles outside the claim book refused;
(2) `refuseEvidenceWrite` — server-side RBAC (`upload_claim_document`);
(3) `evidenceCaseRefAllowedForRequest` — the CT-UX-006 guard
(`server/evidenceClaimBinding.ts`): the trimmed `case_ref` must exist
**exactly** (case-sensitive) in the caller's scoped snapshot claims, or be a
workspace claim whose `tenant_id` exactly equals the signed-in user's tenant.
Unknown/blank/>60 chars refused with 404 `CLAIM_NOT_FOUND`; nothing appended.
(4) For ingest only: the document is processed first; if its extracted
reference (word-boundary regex, first match) differs case-insensitively from
the selected claim → 422 `CLAIM_REFERENCE_MISMATCH`, nothing sealed.

**Store.** `appendEvidence` takes `case_ref` as supplied and seals it into
the hash chain. `readEvidenceOriginal` looks up by exact `evidence_id` inside
the caller's scoped store (another tenant's id → not found → 404).

**Reads.** Vault UI filters by exact `case_ref === claimRef`; workspace vault
counts likewise. Downloads are role-gated (`ORIGINAL_REVIEW_ROLES` +
`insurer_admin` account role) and audited with the served SHA-256.

**Internal (non-HTTP) callers of `appendEvidence`:**
consent outcomes → `case_ref = policy_id` (deliberate policy namespace;
consent screens filter by policy); human-approved agent findings →
`proposal.claim_id`; external-research associations → claim verified present
in workspace + explicit association reason required; hosted synthetic
executor → hardcoded `SYN-RC-004` (deliberate synthetic-only acceptance
binding; skill validation *requires* that exact ref).

## 3. Synthetic reproduction (live server, investigator, this pass)

Fresh tenant; two synthetic claims imported through the real intake
(`CLM-CTUX-001`, `CLM-CTUX-002`); probes against the real endpoints:

| # | Probe | Result |
|---|---|---|
| A | Correct bind (`/api/vault/evidence`, CLM-CTUX-001) | 201, `case_ref` exact ✓ |
| B | Unknown ref (CLM-CTUX-9999-style) | 404 `CLAIM_NOT_FOUND`, nothing appended ✓ |
| C | Prefix / suffix / lowercase variants | all 404 ✓ (exact, case-sensitive) |
| D | Ingest: document names …002, selected …001 | 422 `CLAIM_REFERENCE_MISMATCH`, vault count unchanged ✓ |
| E | Ingest: document names selected claim | 201, exact ✓ |
| F | Ingest: no ref in document, explicit selection | 201, exact ✓ |
| G | Ingest: lowercase ref in document | 201 (mismatch comparison is case-insensitive; binding still uses the exact selected ref) ✓ |
| H | Chain verification after probes | valid ✓ |

## 4. Root-cause verdict

The originally reported failure mode — silent association of evidence with
the wrong claim, including via free-text/synthetic fallbacks — is **not
reproducible** on the HTTP write paths. The remediation already present
(exact-match workspace guard + tenant check + extracted-reference mismatch
refusal + server-side write gate) is coherent, fail-closed, and applied
before append on both endpoints. Frontend auto-selection from the extracted
ref is constrained to the allowed-ref set and re-validated server-side.
The one `startsWith('SYN-')` pattern found is a PII-mask exemption, and
sample-book status is derived from provenance, explicitly never from the
reference string.

Previous findings therefore do **not** all still hold: on the vault write
surface they are remediated. What remains is defence-in-depth debt, not a
live misbinding path:

- **Store-level trust:** `appendEvidence` does not itself validate
  `case_ref`. Protection depends on every caller. The hosted executor's
  deliberate `SYN-RC-004` binding bypasses the HTTP guard (synthetic-only,
  token-gated workflow), and policy-namespaced consent items share the
  `case_ref` field with claim-bound items. → **P2** (register): add a
  namespace-aware assertion or an explicit synthetic allowlist inside the
  store, without breaking the consent policy binding.
- **Extractor first-ref friction:** a document mentioning a policy ref
  before its claim ref draws a spurious 422. Fail-closed; never misbinds.
  → **P3**: extend the mismatch check to all extracted refs.
- **Vault filter clarity:** policy-bound items appear as pseudo-"cases" in
  the vault filter (options = every distinct `case_ref`). → **P3**.

## 5. Regression protection added this pass

`server/evidenceBindingE2E.test.ts` — end-to-end through the real server:
unknown/prefix/suffix/case-variant refs → 404 with nothing appended;
document/claim mismatch → 422 with nothing sealed; correct binds land under
exactly the selected claims; chain remains valid. Mutation-checked: forcing
the binding guard open fails the test; disabling the mismatch check fails
the test; both restored green. Pre-existing neighbours
(`evidenceClaimBinding.test.ts` predicate + source pins,
`uploadEvidenceE2E.test.ts` cross-tenant download 404) continue to pass.

## 6. Before / after

- Before this pass: binding correctness rested on predicate unit tests and a
  source-order pin; no HTTP-level refusal/mismatch test existed.
- After: HTTP-level regression test proves refusals, mismatch handling and
  exact binding against the real server; the vault-write contract cannot
  silently regress without a red test.
- No production behaviour was changed (the guard already existed); the only
  product-code change in this pass is the dependency audit patch
  (see security audit), unrelated to binding.


## 7. Phase 2 addendum — defence-in-depth hardening (2026-12-24)

The residuals from §4 are closed:

- **Store-level guard (CT-UX-006a/007).** `classifyEvidenceBinding`
  (`server/evidenceClaimBinding.ts`) now runs inside `appendEvidence` after
  the tag/tamper/chain checks and before any original is written:
  claim refs must be in the workspace's `claims_preview` (the one exception
  is the vault HTTP route's tenant-verified workspace-registry proof,
  passed explicitly), policy refs in `consent_policies`, and synthetic refs
  only with an explicit `evidence_binding: { kind: 'synthetic' }`
  declaration — `SYN-…` job references from the routes that validate their
  synthetic-only boundary, or the reviewed allowlist (`SYN-RC-004`,
  `CLM-2026-0008`). Undeclared hardcoded synthetic refs and orphans are
  refused (`EVIDENCE_BINDING_REFUSED`, nothing appended). The resolved kind
  is sealed as `binding_kind` and written to the audit log; the chain hash
  inputs are unchanged. All production callers declare their kind (consent
  `policy`, proposals/external-research/HTTP `claim`, hosted/telecom/
  workforce `synthetic`). Proven by `server/evidenceBindingStore.test.ts`
  (including consent simulation still sealing policy evidence) and by
  `server/crossTenantEvidenceE2E.test.ts`; both guards mutation-checked.
- **Ingest references (CT-UX-006b).** `evaluateIngestReferenceBinding`
  judges every extracted reference: the selected claim must be the only
  distinct claim-like ref (policy-first documents now seal), several
  distinct claims refuse as ambiguous, policy-only documents must name the
  selected claim's own policy. `suggested_case_ref` prefers the first
  claim-like ref. Proven unit-wise (`evidenceReferenceBinding.test.ts`)
  and over HTTP (policy-first 201, ambiguous/mismatched 422).
- **Vault namespaces (CT-UX-006c).** Filter options and ledger rows label
  each reference `Claim-linked` / `Policy-linked (consent)` /
  `Synthetic test evidence`; values and filtering unchanged.
- **Cross-tenant suite.** `server/crossTenantEvidenceE2E.test.ts`: two
  synthetic insurer workspaces; cross-tenant manual + ingest attaches
  refused (generic 404, nothing appended either side, no leakage in body
  or audit log), originals downloadable only by their own organisation,
  both chains valid.
