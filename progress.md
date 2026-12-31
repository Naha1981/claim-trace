# ClaimTrace Audit — Progress (what ran, with results)

## Environment recovery (start of session)

- Fresh sandbox: HEAD had been rewound to the branch base (`5087ba1`) with the
  session's files restored as a working-tree patch; 326 files from the pushed
  tip were not materialised. Verified zero content conflicts vs the branch tip
  (`origin/arena/81bbfd0f-claim-trace` @ `f5f11fd6`), then
  `git reset --hard` to the tip. No tracked content lost; untracked proof
  artefacts untouched. `npm ci --ignore-scripts` run (deps were absent).

## Tools inspected (READMEs fetched from GitHub)

- obra/superpowers, OthmanAdi/planning-with-files, Graphify-Labs/graphify,
  NVIDIA/SkillSpector, cloudflare/security-audit-skill, tt-a1i/archify,
  mattpocock/skills, Leonxlnx/taste-skill, thedotmack/claude-mem.
- Verdicts and rationale: `findings.md` §Tool assessment.

## Graphify (code-only, local AST)

- `pip install graphifyy` into `/tmp` venv (Python 3.11.2 — worked).
- `graphify update <repo> --no-cluster`: **18,754 nodes, 45,526 edges**,
  1,876 files. SQL/Terraform extractors absent (23 .sql files contributed
  nothing). `graphify-out/` harvested for statistics, then deleted from repo.

## CT-UX-006 investigation

- Code trace: `server/evidenceOriginals.ts`, `server/evidenceClaimBinding.ts`,
  vault routes in `server.ts` (~L357 guard wiring, ~L1189/L1223 endpoints),
  `store.appendEvidence`/`readEvidenceOriginal`, `evidenceIngestion` extractor,
  all four production `appendEvidence` callers, frontend vault/ingestion filters.
- Existing tests read: `evidenceClaimBinding.test.ts`,
  `uploadEvidenceE2E.test.ts`, `evidenceOriginals.test.ts`.
- **Live synthetic probe** (fresh server, port 3005, investigator, real
  endpoints; script `/tmp/ctux-probe.mjs`, data `/tmp/ctux-data`):
  - correct bind → 201 exact ✓
  - unknown ref → 404 `CLAIM_NOT_FOUND` ✓
  - prefix / suffix / lowercase refs → 404 ✓ (exact, case-sensitive guard)
  - ingest doc≠selected claim → 422 `CLAIM_REFERENCE_MISMATCH`, nothing sealed ✓
  - ingest doc=selected, no-ref doc with explicit selection → 201 exact ✓
  - vault chain valid after all probes ✓
- **Regression test shipped:** `server/evidenceBindingE2E.test.ts`.
  - Pass: 1/1 (then 6/6 with binding unit + upload E2E neighbours).
  - Mutation 1 (guard forced true): **fails** as required. Restored.
  - Mutation 2 (mismatch check disabled): **fails** as required. Restored.

## Security sweep (bounded, evidence-based)

- `npm audit --omit=dev`: initially 1 high (`ws`, GHSA-rx28-c24h-x234 family)
  + 2 moderate (`minimatch`). `npm audit fix` → **ws fixed** (lockfile only,
  6 lines changed); minimatch moderates remain (non-force cannot resolve).
- Hardcoded-secret pattern grep over non-test `src/`+`server/`: no hits.
- Header/guard greps: CSP + X-Frame-Options + HSTS in `httpHardening.ts`;
  nosniff/Referrer-Policy + same-origin POST guard in `server.ts`;
  rate limiting present. Full detail: `docs/audit/security-audit.md`.

## Gates run for this pass (measured)

- `npx tsx --test server/evidenceBindingE2E.test.ts` → 1/1 pass.
- Targeted neighbours (`evidenceBindingE2E`, `evidenceClaimBinding`,
  `uploadEvidenceE2E`) → 6/6 pass.
- Mutations: guard forced open → new test fails; mismatch check disabled →
  new test fails; both restored green.
- `tsc --noEmit` at CI stack-size 8000 → clean. ESLint (new test) → clean.
- `npm audit --omit=dev` after fix: 0 critical / 0 high / 2 moderate
  (`minimatch` transitive, registered P2).
- ci-gates → **493/493 pass** (after `refresh-delivery-hashes --provenance`
  for the lockfile patch; the two provenance specs failed pre-regen as
  designed — snapshot drift detection working).
- Full suite → **3219 tests / 3207 pass / 0 fail / 12 skipped**
  (local run required `npm ci --prefix external-research` for nested deps,
  a sandbox-only caveat; CI installs properly).

## Deliverables produced

- `project_plan.md`, `findings.md`, `progress.md` (this trio, repo root)
- `docs/audit/architecture-report.md`
- `docs/audit/security-audit.md`
- `docs/audit/ct-ux-006-evidence-vault.md`
- `docs/audit/defect-register.md`
- `server/evidenceBindingE2E.test.ts` (new regression test)
- `package-lock.json` (ws audit patch only)


## Phase 2 — defence-in-depth hardening (executed)

- minimatch tree analysis (`npm ls`/`npm explain`/lockfile): flagged copies
  traced to production `eslint`; scoped override applied
  (`minimatch@^11.0.0 → ^11.0.31`), lockfile refreshed; fresh `npm ci` +
  `npm audit` = **0 vulnerabilities** (prod and full). `npm audit fix` /
  `npm update` alone changed nothing — recorded in `findings.md`.
- Store guard: `classifyEvidenceBinding` in `appendEvidence` + `binding_kind`
  sealed/audited; all production callers declare kinds (HTTP claim incl.
  tenant-verified registry proof, consent policy, proposal/external claim,
  hosted/telecom/workforce synthetic). Five existing test fixtures declare
  synthetic bindings (intent unchanged).
- Ingest: `evaluateIngestReferenceBinding` over all extracted refs +
  claim-preferring suggestion + `SYN-CLM-` whole-token extraction.
- New tests: `server/evidenceBindingStore.test.ts`,
  `server/crossTenantEvidenceE2E.test.ts` (2 synthetic tenants, manual +
  ingest, leakage/audit checks), `src/lib/engine/evidenceReferenceBinding.test.ts`;
  classifier/display unit tests extended; vault badge/filter component test.
  Mutation checks: both guards forced open → tests fail; restored green.
- Vault: namespace labels in filter + per-row badge; consent policies wired
  from App state. No redesign.
- Gates measured: neighbours 89/89, 38/38, 23/23; tsc clean; ESLint clean;
  manifests regenerated (`refresh-delivery-hashes --provenance` →
  shipment-readiness → ai-call-inventory) after staging new files;
  ci-gates **493/493**; full suite **3233 tests / 3221 pass / 0 fail /
  12 skipped**; `npm audit` **0** after fresh `npm ci`.
- Branch note: Arena sessions are pinned to branch
  `arena/81bbfd0f-claim-trace`, so Phase 2 commits stack on the same branch
  as PR #187 (history preserved; no second branch can be created here).

## Phase 2.1 — evidence metadata integrity (2026-12-24)

- Owner review of Phase 2: `binding_kind` was sealed in memory + audit but
  had no PostgreSQL column and was outside the chain hash. Registered as
  CT-UX-006d (P2) in `docs/audit/defect-register.md`.
- Migration 022: nullable `evidence_items.binding_kind` + CHECK
  (`claim|policy|synthetic`); wired through append INSERT (`$17`), load
  mapper (whitelist-restore), and `CORE_STORE_MIGRATIONS` (idempotent at
  startup). Seed rows stay legacy NULL — no history rewritten.
- Chain hash v2: kind-bearing records seal with `v:2` + `binding_kind`;
  verification is dual-form (v2 or v1 for kind-bearing; v1-only legacy), so
  historical evidence verifies untouched and nothing was rehashed.
- Tests: `vaultBinding.test.ts` (v2 tamper invalidates; hand-computed v1
  known-answer; Phase-2-window record; mixed chain) and
  `server/evidenceBindingPg.test.ts` (real PostgreSQL restart round-trip —
  runs in CI postgres-integration on PG 16+17; skips locally without
  `CT_TEST_PG_URL`). Local proof via temp-only PGlite harness (not shipped):
  claim/policy/synthetic survive restart, chain valid, audit agrees,
  legacy rows verify. Local harness note: PGlite-socket serves one
  connection — pool forced to max=1 for the proof only; real PostgreSQL
  unaffected.
- Gates: tsc clean (after typing the test's pool handle), ESLint 0 errors,
  `npm audit` 0. Full suite / ci-gates re-run recorded in security-audit
  Phase 2.1 addendum. **Closed on CI evidence:** PR #188 run 52952000574
  (attempt 2) fully green incl. postgres-integration PostgreSQL 16+17;
  attempt 1 failed only at a transient `npm ci` in the test job.
- Branch note: PR #187 was merged upstream (2026-12-31) while this session
  remains pinned to `arena/81bbfd0f-claim-trace`; Phase 2.1 commits stack
  here and need a follow-up PR/fresh branch decision from the owner.
