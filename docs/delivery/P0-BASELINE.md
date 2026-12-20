# P0 baseline: `main` @ `637061d` (20 Dec 2026)

Safety net before P1. Everything here was run in a sandbox on `main` @ `637061d` (Node 24.13.0, the CI version), or read from GitHub's CI results for the same commit. Synthetic data only. No code was changed.

## 1. Headline: `main` is not green

Lawrence's flow can't be proven "unchanged" against a red baseline until these are fixed or consciously accepted.

| Gate (AGENTS.md order) | Result on `637061d` |
|---|---|
| Types (`npm run lint`) | **FAIL**: 5 errors (section 3.1) |
| ESLint (whole repo) | **FAIL**: 3 errors, 75 warnings (section 3.2) |
| Wording gate | clean (200 files) |
| Licence / audit / provenance gates | clean / clean / PASS (39 open review items) |
| Unit tests (`npm test`, the hash-locked script) | **FAIL**: 2,903 tests, 2,866 pass, **27 fail**, 10 skipped |
| CI unit runner (`node scripts/run-ci-unit.mjs`) | **FAIL**: the same 2,903 / 2,866 / **27** / 10 |
| CI gates (`tests/ci-gates/*.spec.ts`) | **FAIL**: 489 tests, 484 pass, **5 fail** |
| Component tests (`src/components/*.test.ts`) | 292 / 292 pass |
| Acceptance pack | 38 PASS, 0 FAIL, 0 BLOCKED; invariants 6/6 |
| Build (`npm run build`) | pass (2,969 modules) |
| Locked tests (`npm run gate:lock`) | pass: 44 locked tests present; **51 passed, 1 skipped** |
| Full browser suite (`npx playwright test`) | **FAIL**: 234 tests, 203 passed, **23 failed**, 8 skipped (22 min) |

**GitHub CI agrees.**
- Run `50584906281` on `637061d` shows `test` red with the **same 23** browser failures, and `postgres-integration` (16 and 17) red.
- Every `main` commit since `0606812` (#103) has a red `test` job:
  - `0606812`: one unit file failed (`server/coreDb.test.ts`). It passed on the PR branch; cause not confirmed.
  - #104, #105 and #106 (the ones I checked): `tests/e2e/tenant.spec.ts:446` failed on GitHub. It passes locally at `637061d`, and it isn't in the 23 now.
  - From #106 (`471d444`): both PostgreSQL jobs are red.
- Nothing in this list is a billing block; these are real test results.

## 2. Lights baseline (the reference every later phase must reproduce)

File: `docs/delivery/p0-baseline/routing-baseline.json`.
- **Captured from:** the sample server (sign-in off, synthetic data, scenarios on), read through `GET /api/v1/claim-routing/overview` and `/claims/:ref`.
- **Repeatable:** captured twice on fresh servers; both files were byte-identical.

| Light | Claims | Value |
|---|---|---|
| Red | 7 | R 290 000 |
| Amber | 7 | R 612 000 |
| Not fully assessed | 7 | R 320 000 |
| Green | 1 | R 26 000 |
| **Total** | **22** (10 claim-book claims + 12 scenarios) | |

- Catalogue `ct-routing-synthetic` v1 (effective 2026-12-14). 9 open reviews.
- For each claim the file records the light, completeness, route, counted hard and soft rules, `inputs_sha256`, and each check's status, counted flag and simulated flag.
- The Daily Triage screenshot shows the same 7 / 7 / 7 / 1.

**How later phases use it:** capture again and compare. Any difference in a light, a count or an `inputs_sha256` means the engine changed.

## 3. The failures, grouped

### 3.1 Types (5)
- `src/navigation.ts:112` (2 errors): `'/ai-agents/hub'` is not a valid route type.
- `src/lib/routing/triage.render.test.ts:68,86` (2 errors): no matching call signature.
- `scripts/live-demo-check.mts:214`: compares with a section id `'agents'` that no longer exists.

### 3.2 ESLint (3)
Duplicate imports in `server/sampleBook.ts`, `server/sampleBook.test.ts` and `src/lib/routing/triage.ts`. PR #112 already fixes the first two.

### 3.3 Unit tests (27)
**17 are database tests** (PostgreSQL through PGlite): RLS, identity, workspace, upload and audit persistence. They fail with `relation "claims_preview" does not exist`.
- **Likely cause:** `migrateCoreDb()` in `server/coreDb.ts` now runs migrations `016` and `017`, which alter `claims_preview`. That table is created by migration `001`, which `migrateCoreDb` doesn't run.
- This came in with #106 (`471d444`, migration 016) and #107 (017), the same commit where GitHub's PostgreSQL jobs turned red.
- **Live site:** the table already exists there. Whether a server on a *brand-new* database would fail to start depends on startup order, which I have **not** confirmed.

**10 are other tests:**
- 3 stale generated files: the AI call inventory, the P10 source-review hashes and the P10 browser-storage list. They need the AGENTS.md rehash.
- 1 navigation contract: expects 52 entries, finds 24 (`grouped navigation contract stays complete`).
- 2 screen tests that no longer match the redesigned screens:
  - "Home renders four tiles": the text "A required check could not run" is missing;
  - "claims queue separates rule signals": a source pattern expects `review?.deadline_at`.
- 4 store inventory tests: a new public store method (`removeClaims`) isn't listed in the ownership inventories ("27 !== 26").

### 3.4 CI gates (5)
The AI call inventory, the P10 hashes, the P10 storage list, the navigation contract and the claims-queue source check. These are the same causes as in 3.3, also counted there.

### 3.5 Browser tests (23), identical locally and on GitHub
- `finding-worksheet.spec.ts`: 15 tests (each times out after 45 s).
- `enterprise-shell.spec.ts`: 3 (icon rail; executive board at 390 and 1440 px).
- `glance.spec.ts`: 2 (Home figures and matrix; claims queue colour filter).
- `finding-review-workspace.spec.ts`: 1.
- `historical-audit.spec.ts`: 1.
- `six-month-ledger-form.spec.ts`: 1.

The redesign commit `348dcb6` changed the screens these tests drive. I haven't confirmed each test's cause one by one.

## 4. Screenshots

Folder `docs/delivery/p0-baseline/screens/`: 5 screens × 3 sizes. Light mode, signed out, sample server, full-page JPEG.

| Screen | Address | Desktop 1440×900 | Tablet 834×1112 | Phone 390×844 |
|---|---|---|---|---|
| Daily Triage | `/` | `daily-triage-desktop.jpg` | `daily-triage-tablet.jpg` | `daily-triage-phone.jpg` |
| Claims queue | `/claims` | `claims-queue-desktop.jpg` | `claims-queue-tablet.jpg` | `claims-queue-phone.jpg` |
| Needs Your OK | `/needs-ok` | `needs-your-ok-desktop.jpg` | `needs-your-ok-tablet.jpg` | `needs-your-ok-phone.jpg` |
| Case Workspace | `/case-workspace` (opens SYN-CLM-001) | `case-workspace-desktop.jpg` | `case-workspace-tablet.jpg` | `case-workspace-phone.jpg` |
| Evidence Vault | `/vault` | `evidence-vault-desktop.jpg` | `evidence-vault-tablet.jpg` | `evidence-vault-phone.jpg` |

In full-page phone and tablet captures, the fixed bottom menu appears partway down the image. That is how full-page screenshots handle fixed bars, not a layout fault.

## 5. Other P0 outputs

- `docs/delivery/P0-ROUTE-MAP.md`: all 70 registry routes and where the menu shows each one today.
- `docs/delivery/P0-PR112-REVIEW.md`: what PR #112 really changes, and the decision you need to make.

## 6. Plan vs code: things that differ from PLAN.md / EXECUTION_PLAN.md

1. **`main` is red** (section 1). The plan assumes a working baseline.
2. **PR #112** doesn't rewrite navigation, rewrite Case Workspace or delete tests. That impression came from comparing an old branch with a newer `main` (see the review).
3. **`LEGACY_ALIASES`** in `src/routes.ts` is private and holds only 2 entries. Most old addresses are resolved by a second list, `ALIASES` / `canonicalRoute()`, in `src/navigation.ts`. P2 has to keep both in step.
4. **"61 pages, seven groups"** is correct for the menu model. `ROUTE_REGISTRY` itself has 70 entries: the 10 extra are old addresses, and `/ai-agents/hub` is covered by the `/ai-agents` prefix.

## 7. How to reproduce

`npm ci --ignore-scripts`, then the commands in the AGENTS.md "Before you open a pull request" list, in that order.
- The browser tests need a Chromium; set `CT_CHROME` to its path.
- The PGlite database tests need no server.
