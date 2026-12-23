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

## Note on delivery

This session is bound to `arena/2023e6a5-claim-trace` (open PR #129); GitHub allows one open PR per branch, so the Step 1 PR is opened per the owner's choice recorded with this PR body.
