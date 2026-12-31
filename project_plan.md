# ClaimTrace — Intelligence, Audit & Improvement: Project Plan

Adopted from *Planning with Files* (methodology only — see `findings.md` §Tools).
This file holds the goal, constraints, and phase checklist. `findings.md` holds
evidence and decisions; `progress.md` holds what actually ran.

## Goal

Evolve the existing ClaimTrace platform (do not rebuild): documented baseline,
CT-UX-006 Evidence Vault investigation, security audit, and only those small,
test-proven improvements the evidence supports.

## Non-negotiables (from the brief)

1. Never rebuild ClaimTrace; preserve architecture, UX, data structures.
2. Never replace frontend/backend without demonstrated necessity.
3. Never delete working functionality; never push to `main`; branch work only.
4. No unnecessary dependencies; agent tooling stays out of the runtime.
5. Never overwrite production data; synthetic data only for tests/probes.
6. Never expose secrets/PII; no unverified completion claims; no prod deploy.
7. DB changes only as reversible migrations in synthetic environments.
8. `Unknown` is not Yes, is not No, and is never a clean assessment (platform principle).

## Phases

- [x] **P1 Discovery (no code changes):** architecture map, component/DB/API
      inventories, test baseline, known technical debt, tool-compatibility record.
- [x] **P2 CT-UX-006:** Evidence Vault cross-claim misbinding investigation;
      reproduce with synthetic records; root-cause; smallest fix if confirmed;
      regression tests.
- [x] **P3 Security audit (bounded, evidence-surface weighted):** authN/Z server-side enforcement, claim isolation,
      cross-claim evidence access, upload safety, secrets/env, sessions, audit
      logging, dependency vulns. Threat-model summary included.
- [x] **P4 Quality:** dependency audit patch (`ws`) + regression test; no speculative refactors.
- [x] **P5 Frontend:** inspection only (identifier consistency verified);
      two P3 friction items registered; no redesign, no cosmetic churn.
- [x] **P6 Memory/docs:** this file trio + reports under `docs/audit/`.

## Deliverables (docs/audit/)

architecture-report.md · security-audit.md · ct-ux-006-evidence-vault.md ·
defect-register.md (P0–P3) · this plan trio · git diff inventory in PR.

## Current state (end of this pass)

- Branch: `arena/81bbfd0f-claim-trace` — this pass's commits on top of `f5f11fd6`.
- `main` @ `11e0d4e` (merge of #186). PR #180 (workbench, in-process) separate.
- Gates measured: full suite 3219 / 3207 pass / 0 fail / 12 skipped;
  ci-gates 493/493; tsc clean; new CT-UX-006 binding E2E mutation-checked.
- Open register items for owner decision: CT-SEC-001 (minimatch upgrade),
  CT-UX-006a (store-level binding assertion), CT-UX-006b/c (P3 UX).


## Phase 2 — defence-in-depth hardening (2026-12-24)

- [x] **P2-1 Store-level binding guard (CT-UX-006a/007):** classifier inside
  `appendEvidence`; claim/policy book checks; synthetic only when declared
  (allowlist + `SYN-…` route-declared); orphans refused; `binding_kind`
  sealed/audited; consent preserved. Tests + mutation checks green.
- [x] **P2-2 Cross-tenant E2E:** two synthetic insurer workspaces; manual +
  ingest cross-attaches refused generically, nothing appended, no leakage,
  originals owner-only, both chains valid.
- [x] **P2-3 minimatch (CT-SEC-001):** traced to production `eslint`;
  one scoped override to 11.0.31 (+ nonrecursive 1.1.14); fresh `npm ci`;
  `npm audit` **0 vulnerabilities** prod + full. No force upgrades.
- [x] **P2-4 Ingest references (CT-UX-006b):** all extracted refs judged
  fail-closed (policy-first seals; ambiguous/mismatched refuse with reason);
  claim-preferring suggestion; `SYN-CLM-` whole-token extraction.
- [x] **P2-5 Vault usability (CT-UX-006c):** claim/policy/synthetic labels
  in filter (values unchanged) + per-row badge; consent policies wired.
- [x] **P2-6 Verification:** targeted neighbours, tsc, ESLint, ci-gates
  493/493, full suite 3233/3221/0/12, npm audit 0. Defect register and audit
  reports updated with actual evidence.

Branch note: this Arena session is pinned to `arena/81bbfd0f-claim-trace`;
Phase 2 commits therefore stack on PR #187 rather than a new branch (the
session cannot create branches). PR #187 history is preserved.

## Phase 2.1 — evidence metadata integrity (CT-UX-006d)

- [x] **P2.1-1 PostgreSQL persistence:** migration 022 (nullable
  `binding_kind` + CHECK enum) in `CORE_STORE_MIGRATIONS`; INSERT binds the
  sealed kind; SELECT mapper restores whitelisted values only; legacy rows
  remain NULL and verify as v1.
- [x] **P2.1-2 Chain integrity:** v2 canonical hash covers `binding_kind`
  for new seals; dual-form verification (v2-or-v1 / v1-only) — no historical
  evidence invalidated or rehashed; bounded residual documented.
- [x] **P2.1-3 Regression tests:** `vaultBinding.test.ts` (tamper, legacy
  known-answer, mixed chain) + `server/evidenceBindingPg.test.ts` (restart
  round-trip claim/policy/synthetic/consent, CHECK + trigger refusals,
  audit/display agreement) wired into CI postgres-integration (PG 16/17).
  Local real-engine proof green; **CI PG 16/17 green (PR #188 run
  52952000574)**.
- [x] **P2.1-4 Gates/docs:** tsc, ESLint, `npm audit` re-measured; security +
  architecture reports and defect register updated; planning trio updated.
  Full suite / ci-gates figures recorded at commit time.
