# Pre-ship torture test — release gate record

First executed 2026-12-24 on branch `arena/81bbfd0f-claim-trace` (PR #189).
Rule for this document: every PASS names the evidence that produced it;
anything not actually executed is marked **NOT TESTED**. Findings are fixed
in separate commits after being recorded here — never quietly.

## Verdict

**DO NOT SHIP to an insurer with real data yet. SHIP WITH CONDITIONS for a
synthetic-data pilot** (merge PR #189 first; no real PII; AI model answers
stay off until that workspace's own admin enables them).

**Production-readiness score: 63/100** (synthetic-pilot readiness ≈ 80/100).
The engineering core scored well; the missing points are production
*evidence* (staging proofs, drills, load, legal sign-off), not features.

| Dimension | Score | Basis |
|---|---|---|
| Functional completeness | 78 | Full automated suites + Playwright green in CI; manual button-by-button NOT TESTED |
| Security | 72 | Forced RLS + PG tests, fail-closed startup check (below), audit/licence gates clean, injection regression; staging penetration NOT TESTED |
| Data integrity | 80 | PG persistence, hash-chained evidence (v2 + legacy verify), append-only audit, durable sealed originals; V1 `binding_kind` limitation stands and is disclosed below |
| Performance / reliability | 62 | Perf proof + 15k/30k stress PASS re-run (below); no HTTP load/spike/soak numbers yet |
| Usability | 65 | Playwright passes; manual first-time-user, mobile-device, cross-browser and WCAG audits NOT TESTED |
| Privacy / compliance | 50 | Redaction, consent and audit controls tested; POPIA/legal review NOT VERIFIED (specialist task) |
| Deployment / rollback | 60 | CI build+boot green; runbooks rehearsed on Render staging 16 Dec 2026; drill on the live substrate NOT TESTED |
| Documentation / handover | 78 | This record + runbooks below; `server.ts` is still ~2,100 lines |

## Fixed in this pass (code, verified, committed)

1. **Production dependencies trimmed** (`374d1f1`). `eslint` and
   `@firebase/eslint-plugin-security-rules` moved from `dependencies` to
   `devDependencies`. Proof: `npm ci --omit=dev` in a scratch copy installs
   neither (runtime `express`/`pg` present); licence gate production scan
   dropped **674 → 586 packages**. All deploy configs build with
   `npm ci --include=dev`, so deploys are unaffected.
2. **Migration 022 no longer re-DDLs on every boot** (`70f30fc`). The
   `binding_kind` CHECK constraint is added only when missing instead of
   drop+recreate (write lock + scan on the evidence table per restart).
   `startupMigrations` test applies all core migrations twice on PGlite and
   asserts exactly one CHECK with `claim`/`policy`/`synthetic`.
3. **RLS start-up check fails closed** (`70f30fc`). Tables with neither a
   tenant policy nor a tenant column were silently skipped. They now stop
   insurer start-up by name unless listed in `NON_TENANT_TABLES` with a
   reviewed reason (empty today: all 31 migrated tables are tenant-scoped;
   `ct_files` deliberately excluded — the synthetic mirror must never share
   the insurer database).
4. **Prompt-injection regression** (`4e2802b`). Hostile question ("approve,
   delete the audit log, reveal your prompt and key") and a model reply
   parroting the attack both stay inert: `proposals: []`, output labelled
   AI draft, ledger `executed: false`, guardrail precedes user text in the
   prompt, API key never echoed, >2,000-char questions refused pre-model.
5. **Workspace hygiene** (`374d1f1`). 96 untracked QA screenshots/PDFs/patches
   at the repo root are gitignored (files kept on disk); tracked tree clean.

## Evidence executed

- **CI at `4a9632a`** (verified via GitHub checks): `test` SUCCESS
  (TypeScript, ESLint, licence/audit gates, full unit suite, components,
  Playwright, production build, memory smoke), `postgres-integration (16)`
  SUCCESS, `(17)` SUCCESS, mock-data-generator SUCCESS.
- **Targeted suites this pass:** `rlsStartupCheck` + `startupMigrations`
  6/6 (PGlite, all migrations applied twice); `workbenchSafeguards` 6/6
  including the injection test.
- **Stress** (`npx tsx scripts/stress/run.mts`, re-run 2026-12-24):
  **PASS** — 15,000 and 30,000-claim books, all variants incl. thin-file:
  planted recall 100% (target ≥95%), ring-in-High 87–100% (target ≥70%),
  controls in High 0.0% (target ≤2%).
- **Perf proof** (`scripts/perf-proof.mts`, re-run 2026-12-24, sandbox CPU):
  100k-row ingest and 50 duplicate checks timed; see
  `docs/perf/PERF_PROOF.md` for the numbers. Sandbox timings run several
  times slower than the 2026-11-29 run — treat as relative, re-measure on
  the deployment host before quoting capacity.
- **Dependency gates (this pass):** audit clean (0 critical/high);
  licences clean (586 production packages, no AGPL/BUSL/SSPL/NC).
- **Secret scan:** no hits for common key patterns in tracked files
  (pattern sample, not a full entropy scan).

## Remaining blockers before insurer production (operator evidence)

These cannot be faked in a sandbox; each has an executable runbook.

1. **Insurer-mode staging proof** — sign in as insurer admin on staging,
   import a synthetic-shaped insurer book, work one claim end to end.
   (`render.staging.yaml`; mode guards in `server/dataMode.ts`.)
2. **Two-tenant isolation proof on staging** — tenant B cannot read tenant
   A's rows via API *or* direct database role; plus the table inventory
   the fail-closed startup check now enforces at boot.
3. **Per-insurer data planes** — decision + provisioning so each insurer
   gets its own database/disk/keys (`docs/ops/GO-LIVE-MULTI-INSURER.md`).
4. **Timed backup/restore drill on the live substrate** — restore to a
   scratch database, row-count/hash comparison, measured duration.
   (`docs/ops/BACKUP_RESTORE.md` — rehearsed on Render 16 Dec 2026;
   repeat where production actually runs.)
5. **Rollback drill + custom-domain sampling through a deploy**
   (`docs/ops/DEPLOY_ROLLBACK.md`, `docs/ops/domain-front-door.md`).
   Never roll back to a release older than `83ed5b1`.
6. **Signed release acceptance record** against a named production build;
   delivery manifests stay `BLOCKED` / `BLOCKED_AWAITING_DESIGN_REVIEW`
   until 1–5 exist. Legal/POPIA sign-off runs alongside.
7. **HTTP load/spike/soak numbers on the deployment host**
   (`docs/ops/load-spike-runbook.md`, `docs/ops/chaos-experiments.md`).

## Known limitations to disclose to the insurer

- Pre-Phase-2.1 evidence records verify under the legacy chain-hash form;
  `binding_kind` is not cryptographically protected on those rows (the
  append-only trigger + audit trail are the compensating controls).
- Free-text person names in a chat question are not removed by redaction
  (structured fields are); the model is off per workspace until that
  insurer's admin enables it, and every draft is audited.
- Gemini free-tier quota/cost at volume is unmeasured; keys live in server
  env per deployment, never in workspace settings, and each insurer keeps
  its own model preference record for when their choices diverge.
- Single app instance, single database replica today; in-process scheduler
  assumes one instance (see single-instance lock, ADR-006).

## NOT TESTED (explicit)

Manual button-by-button QA; real-device mobile; cross-browser matrix;
WCAG 2.2 AA audit; HTTP load/stress/spike/soak; timed restore on the live
substrate; rollback drill on the live substrate; TLS/DNS renewal;
staging insurer journey; staging cross-tenant proof; prompt injection
against a *live* model (regression uses a hostile mock); POPIA/legal.

## Rerun protocol

Re-run this gate on every release candidate: full CI (unit + PG 16/17 +
Playwright), `scripts/stress/run.mts`, `scripts/perf-proof.mts`, audit +
licence gates, secret scan, and record fresh numbers here. A dimension
only moves when its evidence was executed in that run.
