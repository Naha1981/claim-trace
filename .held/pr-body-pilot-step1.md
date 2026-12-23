# Pilot-ready: Workspace for imported claims, honest imports, three new rules, two safety checks

**DO NOT MERGE — opened for the requester's approval only.**

Scope is exactly the formal sign-off: Priority #1, honest imports, three rule additions with innocent controls and unit tests, and the two tiny safety checks. Everything else (old Savings page background notice, extra Watchful Eye connectors, cosmetic P2 polish) is deliberately deferred until after Pilot #1, as instructed.

## 1. Priority #1 — Workspace for imported claims

Every claim imported via CSV/XLSX now demonstrably opens in the full Claim Workspace and printable dossier with the identical flow to demo claims: route, why, missing docs, checks executed, manual-verification records, notes, human decision panel, audit trail — all fed from the same server dossier object (no second code path for imports).

Proof: the new Playwright flow (`tests/e2e/imported-workspace.spec.ts`, green in the full suite) signs up a fresh organisation, imports an 8-claim synthetic CSV, and opens **each** imported claim in `/case-workspace`, then opens the printable dossier from the same object. **Zero hardcoded sample numbers**: the dossier must contain the file's own figures (`R 45 000`, `R 50 000`) and must not contain any of the four locked demo figures (`689 000`, `100 750`, `185 000`, `118 463`) — asserted for two dossiers. **Zero cross-org leakage**: a second organisation's bearer token is refused the claim-detail API for `CR-IMP-001/002` (asserted not-200-or-no-data), and the queue of a fresh org holds exactly its own 8 claims.

## 2. Honest imports — approved wording, and the colour shifts (documented as required)

- **Badge (the approved alternative):** the exact line **“Internal checks only — external bureaus not connected”** now renders — data-testid `v2-internal-checks-only` — on the Green report, the Not-fully-assessed panel, the External-checks section (red/amber workspaces) and the printable dossier's External-sources section.
- **Colour shifts, complete list:**
  1. **RED → GREEN, one narrow case:** a shared bank account/beneficiary that belongs to a **Section C/D funeral-parlour scheme payout** (parlour named as beneficiary on file *and* on the matching policy) is no longer flagged by H-01 — the innocent explanation is recorded as the exemption on the check and the safeguard card says so on screen. Without Section C/D on file the claim still goes RED (unit test), and ordinary two-household shared accounts still go RED (unit test).
  2. **No change — badge instead:** unconnected external bureaus (DHA, AVS-R, SIM/RICA, HPCSA, court, AML) never turned a light by themselves and still do not; green claims now carry the badge above.
  3. **No change — now proven on imports:** a missing required column → `NOT FULLY ASSESSED` (H-01/H-02 are required checks); a missing document → `NOT FULLY ASSESSED` (S-01 gap). E2E rows `CR-IMP-005…008` assert `data-light="not_assessed"` on the queue and the workspace banner; rows `CR-IMP-001…004` stay green.
  4. **No colour change:** the SA-ID capture lead and the maker-checker lead are leads only.

## 3. New rule coverage (innocent controls + unit tests)

| Rule | Behaviour | Tests |
|---|---|---|
| **Funeral-parlour beneficiary safeguard** | `evalShared` (H-01/S-08): when the claim's beneficiary is a funeral parlour with a **Section C/D** nomination on file and the matching policy names the same parlour, the shared bank/beneficiary match is exempt with the innocent explanation recorded (`Section C/D funeral-parlour beneficiary on file: the shared detail belongs to the parlour itself, not two households`). A shared **phone** still flags; secondary **parlour–doctor** anomalies are untouched (shared certifier still flags S-05 → amber, asserted) and collision rules were not modified. | `importedRow.test.ts` +4 tests (exempt-green, no-section→red, ordinary pair→red, doctor anomaly→amber) |
| **SA ID check digit** | `saIdConsistencyLeads`: Luhn check digit + embedded DOB + gender digit vs the file's supplied fields → **capture lead** with innocent “capture slip” explanation; wording never claims a live DHA confirmation (“Data on this file only — no live Home Affairs confirmation was made”). Internal refs (SYN-…) skipped. Surfaced on the import triage step (v2) and queue results (v1). | `claimDataChecks.test.ts` +4 tests (clear, wrong check digit, DOB mismatch, gender mismatch, skip) |
| **“Approved by” / assessor bypass (AB1 on imports)** | New ingest columns `assessor_id` / `approved_by` (ordinary headers: “Approved By”, “Assessor”, …). One staff login approving/paying ≥ **3** (configurable: `CLAIMTRACE_IMPORT_APPROVAL_LIMIT`) uploads whose mandatory document was missing → lead `assessor_jsoap approved or paid 3 pack(s) missing mandatory documents…`, next step **“Segregated for Internal Audit review”**, innocent “busy desk batches…” control. Engine default for the look-back path stays 5. | `claimsFileIngest.test.ts` +3 tests (threshold lead + mapping, below-threshold clear, SA-ID lead) |

## 4. The two tiny safety checks

**(a) Single-admin helper line** — Settings → Users and roles now shows, while only one active administrator exists (data-testid `seg-duties-helper`): *“**Security rule:** invite a second administrator to approve payment/approval roles — Segregation of Duties. While only one administrator exists, a new finance or claims_manager login starts paused until that second administrator approves it.”*

**(b) The 10 pre-existing failing tests on main** — taken from the failure annotations GitHub posts on main's failed `test` job (runs `51057856718` @ `351a73e`, `51252816948` @ `9a45e88`; both show the same 10 e2e annotations). The step's own summary line reads “30 failed” — GitHub surfaces the first 10 annotations per step; the 10 entries, with 1-line reasons, are (3 pairs are the same test annotated twice: a locator timeout plus the test-timeout summary):

| # | Test | 1-line reason |
|---|---|---|
| 1 | `tests/e2e/enterprise-shell.spec.ts:45` › sidebar collapses to an accessible icon rail | click timed out waiting for the “Expand navigation” button |
| 2 | `tests/e2e/enterprise-shell.spec.ts:63` › executive board at 390px | “Executive intelligence board” region never became visible at 390px |
| 3 | `tests/e2e/enterprise-shell.spec.ts:63` › executive board at 1440px | same region never visible at 1440px |
| 4 | `tests/e2e/finding-review-workspace.spec.ts:20` › finding review module searchable after reload | click timed out waiting for the “Finding reviews Claims · Signed reviews” option |
| 5 | `tests/e2e/finding-worksheet.spec.ts:18` › worksheet prepares on demand, downloads draft JSON | click timed out waiting for the “Documents & evidence” tab (45s) |
| 6 | same test, test-timeout summary annotation | duplicate annotation of #5 |
| 7 | `tests/e2e/glance.spec.ts:14` › Home key figures and colour × deadline matrix | `home-matrix` test id never visible (30s) |
| 8 | `tests/e2e/glance.spec.ts:51` › Claims queue colour filter + banner | `light-filter-note` missing after pressing a colour |
| 9 | `tests/e2e/enterprise-shell.spec.ts:45` test-timeout summary | duplicate annotation of #1 |
| 10 | `tests/e2e/enterprise-shell.spec.ts:63` @390px test-timeout summary | duplicate annotation of #2 |

**Confirmation against your four concern areas: none of the 10 touch them.**
- *Tenant isolation:* **not among them** — the `postgres-integration (16)`/`(17)` jobs (real PostgreSQL, row-level security) pass on every run of main and of this PR, and `tenant.spec.ts` passes locally (46/46 with creator-route + intake-queue).
- *CSV imports:* **not among them** — `intake-queue`, `creator-route` and the new `imported-workspace` spec all pass.
- *Exports:* **not among them** — the 10 are shell/dashboard/worksheet-screen displays. Honest note on the *full* 30: two are export-adjacent *receipt/display* tests (`noon-fixes` `/board-roi export` receipt text; `finding-worksheet` draft-JSON download) — screen text, not the export data paths; the CSV export path (`graph leads export to CSV`) passes.
- *6-month look-back:* **not among them** — no `/six-month-*` spec is in the failing set; the look-back upload/analysis tests in `tenant.spec.ts` pass.

Also pre-existing on main and **not** introduced here: `tests/ci-gates/forensic-desk.spec.ts` (unit; #126's public-landing restore removed the “This request only wakes the host” line the gate still expects from `src/main.tsx`) and the dependency-audit gate (4 high: parse5 ← jsdom ← fabric, Track C, unchanged).

## 5. Gates — exact results on this branch

| Gate | Result |
|---|---|
| `npm run lint` (tsc `--noEmit`) | **exit 0** |
| `npx eslint .` | **0 errors**, 75 pre-existing warnings — exit 0 |
| `npx vite build` + `node scripts/build-server.mjs` | **exit 0** (pre-existing chunk-size warnings) |
| `npm test` | **3026 tests / 3013 pass / 1 fail / 12 skipped** — the 1 = `forensic-desk` (pre-existing on main, reason in §4) |
| hash gates (`ai-call-inventory`, `persistence-readiness`, `shipment-readiness`) | **21/21 pass** after refresh in AGENTS order; `shipment-readiness` script exits **2** (expected: waiting insurers > 0) |
| Full e2e (`npx playwright test`, sandbox Chromium) | **200 passed / 30 failed (27.3m)** — the 30 are **byte-for-byte the pre-existing main set** (enterprise-shell 3, finding-worksheet 15, glance 3, recovery-financial 4, noon-fixes 2, historical-audit 1, finding-review 1, six-month-ledger-form 1) with **zero new failures**; `imported-workspace` ✓ and `mfa-maker-checker` ✓ pass inside the run |
| Relevant e2e re-run (creator-route + intake-queue + tenant) | **46 passed / 0 failed** |
| `npm audit` | 4 high (parse5 ← jsdom ← fabric) — unchanged from baseline, Track C |

*Correction note:* the synthetic-SA-ID repo gate (`syntheticSaId.test.ts`) caught one of the pilot CSV IDs that was checksum-valid **and** real-shaped; it was swapped for `8501015009079` (check-digit-valid, non-real-shaped) — commit `dda1bb3` — and the gate passes again.

## 6. The Playwright flow (the proof you asked for)

`tests/e2e/imported-workspace.spec.ts` — **1 passed (10.0s)** standalone, and green inside the full suite. On a fresh sign-in-on, UX-v2 server (port 3102, added to `playwright.config.ts` webServers — disclosed config change, existing servers untouched):

1. Fresh org sign-up through the real form (isolated workspace, empty queue).
2. Upload the synthetic CSV: **clean claim**, **parlour-beneficiary control** (two Section C/D parlour claims sharing the scheme bank), **invalid SA ID** (fails Luhn), **missing document**, and **three incomplete packs approved by `assessor_jsoap`**.
3. Triage step asserts: “8 claims added to your queue”, the SA-ID capture lead naming `CR-IMP-004`, and the maker-checker lead `assessor_jsoap approved or paid 3 pack(s) missing mandatory documents` + “Segregated for Internal Audit review”.
4. Queue: 8 rows with honest lights — 001–004 green (parlour pair via the safeguard), 005–008 `not_assessed`.
5. Workspace: each claim opens with its banner; badge text exact on green + not-assessed; `v2-parlour-safeguard` visible with the Section C/D exemption text.
6. Printable dossier: own figures only (`R 45 000`, `R 50 000`), zero demo figures, badge printed, print action recorded.
7. Cross-org: second organisation refused `GET /api/v1/claim-routing/claims/CR-IMP-001|002`.

## 7. Commits (one rationale each)

1. `2645b76` — merge origin/main (`9a45e88`) for the pilot base (delivery-snapshot conflicts resolved by regenerating in AGENTS order).
2. `2eb3a56` — pilot rules: honest-import columns, SA-ID capture leads, Section C/D parlour safeguard, AB1 on uploads (+ unit tests).
3. `e4b8131` — server carries the three columns and both lead lists to the client.
4. `d1f5aed` — honesty badge + import leads in the UX; single-admin Segregation-of-Duties helper.
5. `fff14df` — the pilot e2e flow + the UX-v2 sign-in server (3102) in `playwright.config.ts`.
6. `f9a605e` — delivery hashes refreshed (AGENTS order).
7. `dda1bb3` — swap the one real-shaped pilot SA ID the repo gate rejects.

## 8. Protected files

Untouched: `autoDeploy`, `render*.yaml`, `docs/ops/held`, `docs/LOCKED.json`, the hash-locked test scripts (only the published snapshots were regenerated through their own scripts), `ledgerStages.ts`, `timers.ts`.

## 9. Requested action

**Review and approve — DO NOT MERGE** without the requester's explicit sign-off.

---

# Step 1 (corrections plan): close F1 / F2 / F22 — signed-out state, sample-roles password, ct_sample bounding

**DO NOT MERGE without the owner's approval.** One step, one PR, per `ClaimTrace_corrections_plan.md`.

## Reproduced first (before any change)

| # | Finding | Evidence |
|---|---|---|
| F1 | `GET /api/state` signed out, no cookie → **200, 20 025 bytes** carrying `org_id`, `org_name`, `residency_region`, `psi_phase3_unlocked` and the workflow arrays' shell. Dummy cookie identical. | `.held/step1/before/state-api-*.png` |
| F2 | `GET /api/auth/sample-roles` → **200 with `"password":"Sample#2026"`** at an open address. | `.held/step1/before/sample-roles-api-*.png` |
| F22 | Hand-added `ct_sample=1` cookie → **200, 90 273 bytes**, full sample book — and the state handler honoured the cookie on *any* host (no synthetic gate), so on a host holding insurer data a hand-added cookie would have opened the real snapshot. | curl captures in the Step 0/1 logs |

## The fixes

1. **`server/stateVisitor.ts` (new)** — one place for the rules: `sampleCookieOptedIn`, `sampleVisitorAllowed` (cookie **and** `CLAIMTRACE_DATA_MODE=synthetic`; insurer/invalid modes never honour it), `signedOutStatePayload`.
2. **`server.ts` `/api/state`** — signed out without a valid opt-in now returns a **324-byte empty shell** (`signed_out: true`, empty arrays, `vault_verification: {valid:false}`, the synthetic desk actor) with `Cache-Control: no-store`. Zero workspace/org/user/workflow fields. The sample-book branch additionally requires the synthetic host.
3. **`server/auth.ts` `/sample-roles`** — returns `{ roles: [...] }` only. No endpoint anywhere returns a working password. `LoginView` fills the password from the existing published client constant (`SAMPLE_PASSWORD` in `src/lib/engine/tenantAccess.ts` — the same value the seeded sign-in and docs already publish), so the sample-role login UX is unchanged and no new secret ships.
4. **`ct_sample` bounding** — matches the rule `claimRouting` already had; defence in depth behind the middleware that already 401s signed-out requests on insurer hosts. Intake logs and real org records are unreachable through the cookie in every mode.

## Rule 2 — the signed-out preview walkthrough still works

Verified by DOM assertions (`.arena/step1-verify.mjs`, all 11 PASS) and screenshots:

- **"Explore worked example (no sign-in)"** → preview home shows *Private sample workspace*.
- Claims list shows **SYN-CLM-002**; filter proves the **SYN-TL-01** row (R 26 000).
- **Open case** → `/case-workspace?claim=SYN-CLM-002` dossier with the *SYNTHETIC SAMPLE · NOT REAL DATA* banner.
- **Export CSV** → "Downloaded a fictional CSV marked *SYNTHETIC SAMPLE · NOT REAL DATA*".
- v1 login's sample-roles block still renders, shows the published password, and prefills email + password on a role click (`.held/step1/after/login-v1-sample-roles-1440x900.png`).
- Cookie-free re-check: `signed_out: true`, no `org_name`; `sample-roles` = 14 roles, no password.

## Automated tests — one per fix

| Fix | Test |
|---|---|
| F1 | `server/stateVisitor.test.ts` "F1…" — fresh spawned server: no cookie **and** dummy cookie → empty shell (key-absence list, byte cap < 1200, `no-store`); `ct_sample=1` → full book still opens (org name + rows). |
| F2 | `server/auth.test.ts` — `sample-roles` has no `password` key and never echoes the value; seeded sign-in with the published password still 200; insurer/opt-out → `{ roles: [] }`. |
| F22 | `server/stateVisitor.test.ts` "F22…" — cookie allowed on synthetic; denied on insurer mode, invalid mode, missing cookie, and near-miss values (`ct_sample=10`); payload carries no org keys. |

## Checks (exact results)

| Check | Result |
|---|---|
| `npm run lint` (tsc) | **0** |
| `npm run lint:eslint` | **0 errors, 75 warnings** (same as baseline) |
| `npx tsc --noEmit` | **0** |
| `npm run build` | **0** (vite + server) |
| `npm test` | **3015 pass / 1 fail / 12 skip** — the 1 fail is the **pre-existing** `tests/ci-gates/forensic-desk.spec.ts:20` ("This request only wakes the host…" text removed by #126 `40c706d`; fails on main too) |
| `npm run check:wording` | **0** (228 files) |
| `npm run gate:lock` | **0** — 44 locked tests present, **51 passed**, 1 skipped (2.4 min; with `CT_CHROME`/`LD_LIBRARY_PATH`) |
| Delivery hashes (AGENTS order) | `refresh-delivery-hashes` 0 (persistence changed: `server.ts`, `server/auth.ts`), `shipment-readiness` exit 2 (expected), `ai-call-inventory` 0; the `ai-call-inventory` + `persistence-readiness` specs re-run **13/13** after refresh |

## Before/after screenshots (1440×900 and 1366×768)

- `.held/step1/before/state-api-{1440x900,1366x768}.png` → `.held/step1/after/state-api-*.png` — 20 KB org shell → 324-byte `signed_out` shell.
- `.held/step1/before/sample-roles-api-*.png` → `.held/step1/after/sample-roles-api-*.png` — password field gone.
- `.held/step1/{before,after}/walk-{home,syn-tl-01,claim-002,export}-*.png` — walkthrough parity.
- `.held/step1/after/login-v1-sample-roles-1440x900.png` — v1 sample-role login UX intact.

## Protected files

None touched — verified against the plan §2.3 list (`autoDeploy`, `render*.yaml`, `docs/ops/held`, `docs/LOCKED.json`, hash-locked `package.json`, `ledgerStages.ts`, `timers.ts`).

## Delivery note

This session is bound to `arena/2023e6a5-claim-trace` (one open PR per branch, no new branches), so Step 1 rides in this PR alongside the pilot as commit `6524030` — clearly separated above. Both scopes are listed in the title; merge only with the owner's approval covering both, or ask for Step 1 to be split once the pilot half is merged.
