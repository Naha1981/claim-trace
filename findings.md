# ClaimTrace Audit — Findings (evidence & decisions)

Companion to `project_plan.md` and `progress.md`. Reports in `docs/audit/`.

## Tool assessment (Phase 1 prerequisite — what actually runs here)

Environment facts: Arena sandbox; egress only to github.com / npmjs / pypi;
Python 3.11.2; no Claude Code / Codex / Cursor harness (no `~/.claude/skills`
equivalents are loaded); sessions are ephemeral.

| Tool | What it is | Compatible here? | Decision |
|---|---|---|---|
| Superpowers (obra) | Methodology skill-pack for Claude Code/Codex/Cursor etc. | No harness to install into | **Method adopted, not installed.** Spec→plan→TDD discipline followed manually. Not claimed as installed. |
| Planning with Files | Markdown planning skill (task_plan/findings/progress) | Method is plain files | **Adopted directly** — this trio. No code dependency. |
| Matt Pocock skills | Small composable engineering skills (plugins / skills.sh) | No harness | **Practices noted** (shared language, ADRs already present in repo). Not installed. |
| Graphify | PyPI `graphifyy`; local tree-sitter AST → knowledge graph | Yes (pypi reachable) | **Ran code-only** in a `/tmp` venv: 18,754 nodes / 45,526 edges over 1,876 files. Output folder removed from repo afterwards; stats cited in architecture report. SQL/Terraform extractors missing (23 .sql files contributed nothing) — DB map taken from migrations directly. |
| Taste Skill | Frontend design skill (`npx skills add` for harnesses) | No harness; cosmetic-redesign risk | **Not installed.** Phase 5 limited to a defect-focused inspection; no redesign performed (see register P3 items). |
| Cloudflare security-audit | Multi-agent audit skill + Node scripts (OpenCode/Claude Code/Codex) | No sub-agent harness | **Method adapted single-agent**: unit-by-unit review, finding contract (attack path/impact/fix/second-check), threat-model summary. Executed for the evidence/auth surface; full-repo multi-agent run not claimed. |
| NVIDIA SkillSpector | PyPI skill scanner, needs Python ≥3.12 (YARA wheels) | **No** — sandbox has Python 3.11.2, no uv | Could not run. Manual inspection of the skills whose *methods* were adopted (planning-with-files, cloudflare audit): both are instruction/script packs with no ClaimTrace runtime changes; nothing was installed into the product or the agent environment from them. Recorded honestly rather than simulated. |
| Archify | Skill generating interactive HTML diagrams | No harness | **Not installed.** Equivalent architecture diagram produced as Mermaid in the architecture report. |
| Claude-Mem | Claude Code memory plugin (captures sessions, AI-compressed store) | No Claude Code hooks in Arena | **Skipped.** Also the wrong risk trade for an insurer-claims codebase (retention of session content) when the planning files already serve as durable memory. |

Rule honoured throughout: **no agent tool was added to ClaimTrace's runtime
dependencies** (`package.json` unchanged except the audit-fix lockfile patch).

## CT-UX-006 — Evidence Vault cross-claim misbinding (Phase 2)

**Verdict: not present on the HTTP write paths today.** A prior remediation is
in place and was verified live with synthetic records (probe matrix in
`docs/audit/ct-ux-006-evidence-vault.md`):

- `server/evidenceClaimBinding.ts` — exact, case-sensitive membership in the
  caller's workspace book, or exact tenant match for secondary workspace
  claims; unknown/blank/overlong refused. Applied **before** append on both
  `POST /api/vault/evidence` and `POST /api/vault/ingest`, behind
  `refuseOutsideClaimBook` + `refuseEvidenceWrite` (server-side RBAC).
- Ingest additionally refuses (422 `CLAIM_REFERENCE_MISMATCH`, nothing sealed)
  when the document's own extracted reference names a different claim.
  Extractor: word-boundary regex; first extracted ref is the suggestion; the
  check is fail-closed. The UI auto-selects only refs inside the allowed set
  (`EvidenceIngestion.tsx`), and the server re-validates regardless.
- Downloads: exact `evidence_id` lookup inside the caller's scoped store;
  cross-tenant → 404 (existing E2E). Originals are content-addressed by
  SHA-256 under a per-org directory, hash-verified on write/read.
- Frontend filtering is exact (`case_ref === claimRef`); no substring/fuzzy
  claim resolution exists on vault paths. Identified `startsWith('SYN-')`
  usage is PII-mask exemption only; sample-book determination explicitly
  reads provenance, never the ref string (`server/claimRouting.ts`).

**Residual surfaces (registered, not the original P0):**

1. `store.appendEvidence` itself trusts `case_ref`. Internal callers bind:
   consent evidence → `policy_id` (deliberate second namespace, filtered by
   policy in consent screens); proposal-approved agent findings →
   `proposal.claim_id`; external-research associations → validated claim;
   hosted synthetic executor → hardcoded `SYN-RC-004` (deliberate,
   synthetic-only acceptance binding; bypasses the HTTP guard; items sit
   under that synthetic case in any workspace that seals them).
   → P2 defence-in-depth recommendation; no behaviour change made.
2. Ingest mismatch uses only the *first* extracted ref — a document that
   mentions a policy ref before its claim ref draws a spurious 422
   (fail-closed friction, never a misbind). → P3.
3. Vault case filter lists policy-bound consent items as pseudo-cases
   (options built from every distinct `case_ref`). → P3 clarity.

**Regression test added:** `server/evidenceBindingE2E.test.ts` (real server,
synthetic claims CLM-BIND-001/002): unknown/prefix/suffix/case-variant refs
→ 404 with nothing appended; document/claim mismatch → 422 with nothing
sealed; correct binds exact; chain valid. Mutation-checked both guards
(test fails with each guard disabled; passes after restore).

## Security audit headlines (Phase 3 — detail in docs/audit/security-audit.md)

- Server-side enforcement verified on the evidence surface (RBAC matrix
  `can()` in the write gate; review-role set + account-role set on originals
  download; no-claim-book account refusals; same-origin POST guard;
  per-user rate limits).
- Tenant isolation: AsyncLocalStorage-scoped stores; evidence guard tenant
  check; cross-tenant originals 404 (E2E-proven, pre-existing).
- Upload safety: strict base64, size caps at every layer, MIME detected vs
  declared both recorded, content-addressed storage outside the public tree
  (0600 files / 0700 dirs), ZIP/PNG guards in the hosted path.
- Audit logging: append-only; evidence reads logged with served hash;
  integrity sweeps logged with totals.
- Dependencies: `npm audit` (prod) — **ws high fixed** via `npm audit fix`
  (lockfile-only, 6 lines); **2 moderates remain** in transitive `minimatch`
  (non-force fix cannot resolve; needs an explicit upgrade decision → P2).
  Dependabot is configured; 678 production dependencies is a large surface.
- No hardcoded secrets found in non-test `src/`/`server/` (pattern grep).
- This audit does **not** assert POPIA or any regulatory compliance.

## Baseline facts (Phase 1)

- Census: `src` 610 files (280 components), `server` 354, `tests` 119,
  `db` 22, `scripts` 71. `server.ts` ≈111 route registrations plus 50
  router modules. 21 SQL migrations (identity/workspaces, evidence
  originals, RLS, audit append-only, routing, consent…).
- Graphify code graph: 18,754 nodes / 45,526 edges (contains 14,304;
  calls 13,019; imports 6,863). Genuine hubs: `server.ts`, `store.ts`,
  `engine/types.ts`, `workspaceApi.ts` (plus bundled-worker noise).
- Test baseline inherited green at branch head (CI on #186/#180 runs);
  this pass adds 1 E2E test and re-runs gates (see `progress.md`).

## Decisions

- No rebuild, no redesign, no dependency additions. Code changes limited to:
  (1) new regression test file, (2) lockfile audit patch. Everything else is
  documentation + registration of P2/P3 items for owner decision.
- Frontend (Phase 5): inspected, no code changed — the two friction items are
  registered P3 with smallest-fix sketches rather than cosmetic churn.


## Phase 2 — defence-in-depth hardening (evidence)

**Store guard design (CT-UX-006a).** `classifyEvidenceBinding` runs inside
`appendEvidence` after tag/tamper/chain checks, before any original write.
Declared kinds: `claim` (must be in this workspace's `claims_preview`; the
single exception is the HTTP route's tenant-verified workspace-registry
proof, flagged explicitly), `policy` (must be in `consent_policies`),
`synthetic` (explicit declaration + allowlisted ref `SYN-RC-004` /
`CLM-2026-0008`, or a `SYN-…` ref from a route that already validated its
synthetic-only boundary — hosted executor, telecom sample, workforce).
No declaration → inferred from the books; in neither book → refused orphan.
Undeclared `SYN-RC-004` is refused. Resolved kind is sealed as
`binding_kind` (chain-hash inputs unchanged, so existing chains verify) and
audited. All seven production callers declare their kind; consent behaviour
proven unchanged by test.

**Existing-test fixtures.** Five test files appended evidence under arbitrary
orphan refs (`SYN-ORIG-01`, `SYN-RACE`, …). They now declare
`evidence_binding: { kind: 'synthetic' }` — the honest description of what
those fixtures always were. No test intent changed.

**Ingest evaluation (CT-UX-006b).** `evaluateIngestReferenceBinding`:
claim-like refs present → selected must be the only distinct one
(case-insensitive); several distinct claims → ambiguous refusal;
policy-only → must name the selected claim's own `policy_ref`; none →
explicit selection stands. Extractor also gained `SYN-CLM-\d+` (whole-token
synthetic claim refs instead of a `CLM-` substring) and
`suggested_case_ref` prefers the first claim-like ref.

**Cross-tenant E2E (Task 2).** Two signup tenants + investigators, distinct
imported claims. Cross-manual → generic 404 (body contains neither ref nor
tenant name), cross-ingest → 404, doc/other-claim → 422 with reason,
policy-first → 201, ambiguous → 422, originals owner-only (note: evidence
IDs are per-workspace sequential, so the suite downloads before B seals an
item with a colliding ID — B's own EVD-0002 is B's own original, not a leak).

**minimatch (CT-SEC-001).** Flagged copies traced: `eslint` (production dep)
→ `@eslint/config-array` + `@typescript-eslint/typescript-estree` →
`minimatch@11.0.12`; `@isaacs/nonrecursive-glob-match@1.1.0` via minimatch
itself. `exceljs` copies 3.1.5/5.1.9 are outside advisory ranges.
`npm audit fix` and `npm update minimatch` both changed nothing (ranges
already permit patched releases; npm does not move transitive pins
unprompted). Smallest safe step: one scoped override
`"minimatch@^11.0.0": "^11.0.31"` — lockfile-only effect (11.0.31 +
nonrecursive 1.1.14, nested v3/v5 untouched), fresh `npm ci` clean,
`npm audit` prod+full = 0. No `--force`, package.json +1 line.

**Vault labels (CT-UX-006c).** `evidenceBindingKind/Label` in
`evidenceDisplay.ts`; vault filter options labelled per namespace (values
unchanged), per-row badge `data-testid="vault-binding-kind"`, consent
policies threaded App → vault. No navigation/layout redesign.

**Measured gates (Phase 2).** Targeted neighbours 89/89 + 38/38 + 23/23;
new tests: store 1/1, cross-tenant E2E 1/1, reference-binding 6/6 (+5
hardening), classifier 8/8, vault component 6/6 (run directly; not in the
`npm test` glob), display 9/9 combined. Mutations: classifier forced to
`claim` → store+classifier tests fail (5); ingest evaluator forced `ok` →
reference tests fail (1); restored green. tsc (CI stack size) clean, ESLint
clean on all touched files, ci-gates 493/493, full suite 3233/3221/0/12,
`npm audit` 0 vulnerabilities (prod and full) after fresh `npm ci`.

## Phase 2.1 findings — binding_kind integrity gaps (CT-UX-006d)

**Persistence gap.** Phase 2 sealed `binding_kind` on the record and in the
audit detail, but `evidence_items` had no column: the PostgreSQL INSERT
never wrote it and the load mapper never read it. After restart the kind
was silently re-derived (`evidenceDisplay` fallback from the books), so
the displayed classification looked right while the sealed value itself
was lost — derivation masquerading as persistence.

**Integrity gap.** `computeChainHash()`'s canonical form
(`evidence_id, org_id, case_ref, evidence_tag, uploader_id, created_at`)
excluded `binding_kind`, so relabelling a record's namespace passed chain
verification. In PostgreSQL the append-only trigger blocked in-place
UPDATEs (compensating control); JSON mode had none.

**Fix shape.** Additive migration 022 (nullable + CHECK), INSERT/SELECT
wiring, v2 canonical hash for kind-bearing seals, dual-form verification
(v2-or-v1 kind-bearing, v1-only legacy). Key constraint discovered in
testing: Phase-2-window records carry a kind but v1 hashes — strict
v2-only verification breaks them ("chain verification failed before
append"), hence dual acceptance with a documented bounded residual
(kind-addition to legacy records is shape-identical to a genuine
Phase-2-window record; trigger + audit log compensate).

**Harness lesson.** @electric-sql/pglite-socket serves a single connection
by default (`--max-connections`); the store pool (max 3, 10s connect
timeout) fails concurrent load queries against it. Local proof used a
pool-max-1 wrapper around `pg.Pool` (temp-only, `/tmp`, never shipped).
The committed CI test needs no such shim — real PostgreSQL 16/17.
