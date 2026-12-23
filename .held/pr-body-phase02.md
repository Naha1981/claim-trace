# Phase 0–2 delivery: stale-test resolution, catalogue rules, MFA maker-checker e2e, scope invariant, readiness register

Branch base: this branch was cut from `4feeebf` of `main` and merged `origin/main` at `351a73e` (#127) into it (`d6781fe`), so every gate below runs on top of the current main line. Work proceeds in the approved order: Phase 0 → Phase 2 → Phase 3 (done) → this PR (Phase 4). **This PR is for review only — do not merge without the requester's sign-off.**

## 1. What this PR delivers

- **P0-1** — the six stale test groups resolved against git history (no assertion weakened).
- **P0-2** — `synthetic_only` derived from `insurerData()` in the audit-upload DB row **and** the `AUDIT_UPLOAD_CREATED` payload.
- **P1-1** — statutory suicide cap of 365 days (funeral/microinsurance; life keeps configured wording) with U8 wording lead; `LIMITATIONS.md` updated.
- **P1-2** — six catalogue rules with innocent explanations + tests: **A9** employer Sections G/H N/A on retail, **5a** 31-day prior-insurer continuity waiver (ingest columns `prior_policy_end_date` + `continuity_verified`), **U9** AR vs CAS on fatal accidents, **E12** Letters of Executorship only where the estate is claimant/payee, **Reg 21** BI-1663 required on both certified paths with the DHA-1680 hint, **AB1** approver-bypass engine rule.
- **P1-5** — Playwright spec `tests/e2e/mfa-maker-checker.spec.ts`: real TOTP MFA enrolment + maker-checker decline with separated maker/approver identities.
- **P2-1** — `removeClaims` refuses non-`original` workspaces before touching PG (`REMOVE_CLAIMS_PG_SCOPE_VIOLATION`), proven by unit test.
- **P2-2** — `/shots.tmp/` ignored.
- **P2-4** — the four locked demo attribution figures join `DEMO_ONLY_LITERALS` with an empty-insurer render guard + detector calibration.
- **P2-5** — `docs/delivery/ENTERPRISE_READINESS_REGISTER.md`: every readiness item labelled CONFIRMED/INFERRED/MISSING/BROKEN/UNKNOWN, Track A/B/C mapping, `/owner` route noted.

## 2. P0-1 rationales, one per group

| Test group | Root cause found in git history | Resolution |
|---|---|---|
| `claimAgentAnalysisFailure` + `proposalReviewFailure` (method count) | `471d444` (#106) added the `removeClaims` method; count is 26→**27** | counts updated to 27 (both files), with `git log`/AST evidence |
| `storeCommandIsolation` (store boundary) | same commit registered outputs but **missed** `storeCommandIsolation.test.ts` | boundary 18→**20** + `removeClaims` in the outputs inventory |
| `boot-watchdog` (microtask flush) | two `await Promise.resolve()` hops cannot drain a 3-hop microtask chain | one `setImmediate` flush — **assertion unchanged** |
| `index.html` (splash query) | the server renders `BootSplash` **without** `id="ct-boot-msg"`; only the client tree carries it | selector now queries the real `.ct-boot-msg` node |
| `forensic-desk` (wake-up wording) | `018c382` reworded the host wake-up line | regex updated to the current line (`This request only wakes the host…`) |

## 3. Phase 3 gate outputs (exact)

| Gate | Result |
|---|---|
| `npm run lint` (tsc, no emit) | **exit 0** |
| `npm run build` (client + server) | **exit 0** (pre-existing warnings: one chunk >500 kB, ineffective dynamic imports) |
| `npm test` | **3011 tests / 2999 pass / 0 fail / 12 skipped — exit 0** (baseline on this branch was 3001/2982/7 fail; the 7 base failures were fixed by P0-1) |
| `npm run test:e2e` (full suite) | **198 pass / 30 fail / 8 skip** — see §4; the two new P1-5 specs pass inside the run |
| `node scripts/refresh-delivery-hashes.mjs` → `shipment-readiness` → `ai-call-inventory` | run in AGENTS order; `persistence-readiness` reports `changed: []` at final state; `shipment-readiness` exits **2** (expected: waiting insurers > 0) |
| `npm audit` | **4 high, unchanged from the Phase-1 baseline**: parse5 ← jsdom ← fabric@7.4.0 (Track C — no `audit fix --force`) |
| Import benchmark (2k/10k/20k) | see §5 — recorded in `qa/load/results/2026-12-22_import-benchmark_2000-10000-20000.json` |
| Browser check (AGENTS.md step 3) | **6/6 checks pass, zero console/page errors** on the built preview: logged-out home/`/owner`/`/claimant-portal`, sample-investigator sign-in (v2 form), signed-in `/settings` (honest sample-role note), signed-in claims queue |

## 4. The 30 e2e failures are pre-existing at origin/main in this environment (disclosure)

- With **all of this branch's code stashed** (`git stash` → clean `d6781fe` tree), the same 30 failures reproduce **identically**; at detached `origin/main` `351a73e` the same specs also fail with the same totals (**7F/4P**).
- `ci.yml` lines 58–59 **do** run `npm run test:e2e` with the official `npx playwright install chromium`, and CI was **green** on #127 at `351a73e` — so these are **sandbox-environment failures** (this environment uses a sparticuz Chromium 158 build), not regressions of this branch. They are reported honestly rather than fixed here.
- Also disclosed: the root `playwright.config.ts` 3100 webServer now creates its own `mktemp` data folder so a running local preview cannot block the e2e boot (needed to run the suite in this environment; CI behaviour is otherwise unchanged).

## 5. Import benchmark (required by P1-2)

| Rows | Files | p50 | p95 | Throughput | Server RSS peak |
|---|---|---|---|---|---|
| 2 000 | 1 | 239 ms | 239 ms | 8 102 rows/s | ~210 MB |
| 10 000 | 5 | 307 ms | 513 ms | 6 121 rows/s | ~278 MB |
| 20 000 | 10 | 525 ms | 895 ms | 4 394 rows/s | **~303 MB** (vs Render 512 MB) |

Scripted (`qa/load/import-bench.mjs`), uploading through the product's real intake route against a built server with a synthetic store (no PostgreSQL in this sandbox — the caveat the benchmark JSON records).

## 6. What is deliberately NOT in scope / known gaps

- **MISSING (register):** there is **no decline/approve UI** in the running app for claims — AB1 and the maker-checker rule are **engine-only**; the e2e drives the decision through the authenticated API as a stand-in. The register records this as MISSING so a UI gap cannot hide behind a green engine test.
- **Track C (unchanged):** 4 high audit findings (parse5 ← jsdom ← fabric) — deferred, not regressed.
- Scratch directories (`.held/`, `.phase0/`, `.arena/`) and `/tmp` state are intentionally untracked.

## 7. Proposed verdicts (from the Phase-1 baseline, restated for sign-off)

- **A — GREEN:** all P0/P1/P2 items in this PR implemented, tested, and gated.
- **B — AMBER:** readiness register delivered, but with recorded MISSING items (claims decline-approver UI; engine-only AB1) and Track C audit debt.
- **C — RED:** production PostgreSQL + official-Chromium e2e + `npm audit` remediation remain open environment/triage work outside this sandbox.

*(Proposed — the requester has not contested these; final wording is theirs to confirm.)*

## 8. Verification quick-start

```bash
npm run lint && npm run build && npm test
node --stack-size=8000 node_modules/typescript/bin/tsc --noEmit -p .   # lint
LD_LIBRARY_PATH=… CT_CHROME=… npx playwright test tests/e2e/mfa-maker-checker.spec.ts
node .arena/browsercheck.mjs   # 6/6 against a running preview on :3000
```

## 9. Commits (one rationale per group)

1. `36938bc` **P0-1** — six stale test groups resolved against git history.
2. `a815aee` **P0-2** — `synthetic_only` from `insurerData()` in row + event.
3. `960ca00` **P2-1 + P2-2** — removeClaims workspace-scope invariant, `shots.tmp` ignore.
4. `003faa1` **P1-1 + P1-2** — statutory suicide cap + six catalogue rules + continuity ingest columns.
5. `451e0cd` **P1-5** — TOTP enrolment + maker-checker SoD e2e (+ e2e data-dir fix).
6. `1e55566` **P2-4 + P2-5** — demo-figure leak guard + readiness register.
7. `93f264e` **Evidence** — refreshed delivery hashes + import-benchmark JSON.

## 10. Requested action

Review only. **STOP — do not merge** until the requester signs off on the verdicts in §7 and the disclosures in §4/§6.
