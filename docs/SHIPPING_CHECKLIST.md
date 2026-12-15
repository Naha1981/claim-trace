# ClaimTrace: shipping checklist and handover declaration

Date: 14 December 2026. Code: branch `arena/d4ca1e25-claim-trace`, built on `main` at `1013007` (PR #92).
Every "Done" below has its evidence next to it. Nothing here says a check ran unless it ran.

## Declaration

**ClaimTrace is ready to hand over to insurers so they can load their own test or real claims**, on an
insurer-mode service set up as in "Switch it on" below. The owner has decided that what each insurer
uploads is that insurer's call, and states the POPIA position has been presented to insurers.

ClaimTrace recommends; the insurer decides. It never pays, declines or holds a claim, and the regulated
payout clock is never touched.

## Switch it on (owner, about 15 minutes on Render)

1. In Render, create a new Blueprint from `render.insurer.yaml`. This is a separate service, so the
   sample site at claimtrace.nahalabs.co.za keeps running unchanged.
2. When Render asks, paste `DATABASE_URL`: the database's **external** URL with `?sslmode=verify-full`
   at the end. Insurer mode refuses to start unless `DATABASE_URL` ends with `sslmode=verify-full`, or
   ends with `sslmode=verify-ca` and `CLAIMTRACE_CORE_DB_CA_PEM` holds the database's CA certificate;
   no sslmode, `require`, `prefer` and `disable` are all refused, with a message naming the fix.
3. When Render asks, set `NAHASHIELD_REGION` to where the data is hosted (for example `frankfurt`).
4. Optional AI drafts: add `CLAIMTRACE_MODEL_MODE=cloud_api`, `CLAIMTRACE_AI_API_URL`,
   `CLAIMTRACE_AI_API_KEY` and `CLAIMTRACE_AI_MODEL`.
5. Deploy. Each insurer signs up at `/` and becomes the administrator of its own organisation.
   Then it adds its team under Settings and uploads its claims file.

If a safeguard is missing, the service refuses to start and its log lists every setting to fix.
That is deliberate: a typo can never leave an insurer's data open.

## What changed in this release

| Item | What it means for insurers | Evidence |
|---|---|---|
| Upload works with the database on | Claim files upload into PostgreSQL | `server/uploadPostgres.test.ts` 3/3; fails 0/3 on the old code. Live: 2 claims uploaded and still there after a restart |
| Insurer staff can add a claim by hand | Admin, claims manager, assessor, investigators and head of recoveries can register claims; finance, legal, executive and compliance cannot | Test "2.1 insurer staff register claims" passes; fails on the old code. Live: admin got 201, finance got 403 |
| Insurer data mode | Every feature runs on the insurer's own claims | `server/dataMode.test.ts` 5/5. Live run below |
| Signed-out access closed on insurer services | No sample landing; every screen needs sign-in | Live: `/api/state`, `/api/workspace`, `/api/intake/profiles`, `/api/enterprise/state` all 401 when signed out. Gate `security-finding-visitor-bypass.spec.ts` |
| Database-enforced separation everywhere | The database itself refuses another insurer's rows on all 29 tables | New `db/migrations/012_recon_rls.sql`; `server/reconRls.test.ts` 4/4, fails on the old code. Live: 0 tables without forced row-level security |
| Activity analytics | Managers see claims added, decisions, AI drafts, exports, refused actions and people active (7/30/90 days), with counts only | `server/activityAnalytics.test.ts` 3/3; on the Ops screen |
| Honest labels | Screens, legal pack, drafts and the assistant no longer call an insurer's own data "sample" or "synthetic" | `engine.test.ts` legal-pack test; assistant and routing tests |
| Dependency security fix | Zip Slip advisory in an Excel library closed | `npm audit --omit=dev`: high 2 → 0 |

## Software lifecycle checklists

### 1. Requirements
| Check | Status | Evidence |
|---|---|---|
| The owner's request written down and traced | Done | Both bugs fixed; lock removed; security, analytics and checklists added (this file) |
| Standing rules kept (tenant from the sign-in token only, no API key in responses or logs, people approve, ClaimTrace never pays or declines) | Done | Tests: `aiDraft.test.ts` (key never logged), `workspaceApi.test.ts` (tenant from token), `claimRouting.test.ts` (claims never written) |

### 2. Design
| Check | Status | Evidence |
|---|---|---|
| One switch decides the data mode; a typo stops the server | Done | `server/dataMode.ts`; `dataMode.test.ts` |
| Insurer mode starts only with its safeguards in place | Done | Live: a server missing the database, secret and production setting refused to start and named all three |
| Insurer and sample sites kept apart | Done | `render.insurer.yaml` (new service); `render.yaml` unchanged |

### 3. Build
| Check | Status | Evidence |
|---|---|---|
| Type check | Done | `tsc --noEmit`: 0 errors |
| Lint on every changed file | Done | ESLint: 0 errors (1 warning in existing code) |
| Production build | Done | `npm run build`: built |
| Clean install from the lockfile (how Render installs) | Done | `npm ci --include=dev --dry-run`: succeeds |

### 4. Test
| Check | Status | Evidence |
|---|---|---|
| Full automated suite | Done | `npm test`: 2,630 tests, **2,625 pass, 0 fail**, 5 skipped (skipped tests need outside services) |
| Acceptance pack | Done | 38 pass, 0 fail, 0 blocked; invariants 6/6 |
| Browser tests (Playwright) | Done | 223 passed, 8 skipped |
| Every fix has a test that fails without it | Done | Upload (0/3 on old code), add claim (fails on old code), reconciliation separation (3 of 4 fail on old code) |
| Real end-to-end run on real PostgreSQL 17 with certificate-checked TLS, as an ordinary app account (not a superuser) | Done | See "Live insurer-mode run" below |

### 5. Security
| Check | Status | Evidence |
|---|---|---|
| Sign-in required for all insurer data | Done | Live: 4 routes return 401 signed out |
| Each insurer sees only its own data | Done | Live: insurer two saw none of insurer one's claims or reconciliation records |
| Row-level security forced on every table | Done | Checked at every insurer-mode start-up (`server/rlsStartupCheck.ts`, `rlsStartupCheck.test.ts`); live: 30 of 30 tenant tables |
| Roles enforced on the server | Done | Live: finance refused when adding a claim (403) |
| Strong sign-in secret, verified database TLS (verify-full, or verify-ca with a CA certificate), production build enforced | Done | `dataMode.test.ts`, `postgresTls.test.ts`; live start-up refusal with no sslmode and with sslmode=require (added 15 Dec after review: before that, a URL with no sslmode passed the start-up check) |
| Practice-only screens left out of an insurer's workspace | Done | Only the three practice-only screens of the 78 features (acceptance map `/acceptance`, sample sign-in `/tenant`, worked case example `/see-worked-case-example`) are unreachable on insurer data: no menu entry, tile or search result; a direct address shows "Not for your role". Everything else, including the whole AI agents section, stays. The sample site keeps all three. One flag: the existing data mode. `src/lib/practiceScreens.ts`, `tests/ci-gates/practice-screens.spec.ts`; live check, 15 Dec |
| Database backup restores every committed row | Done (test rig) | Online base backup taken while about 10,000 rows were being written: all 6,702 rows committed before the backup closed were restored, every app table identical, row-level security still forced on 30 of 30 tables (15 Dec). An earlier hand-copied backup missed one row; the by-the-book procedure did not. Render's own backup restore is still to be tried on the paid database |
| No secret echoed in errors or logs | Done | `dataMode.test.ts`; `aiDraft.test.ts` |
| ID numbers, phone numbers, emails and bank account numbers removed before any AI prompt | Done | Unchanged redaction; reported by `/api/ai/status` in insurer mode |
| Static code scan of changed code (Semgrep JavaScript and TypeScript rules) | Done | 0 security findings on added lines (6 style notes: translation and template-string rules) |
| Dependency audit (production) | Done | High 0, critical 0. 6 moderate remain in the Excel library's writing path (archiver, glob, uuid); fixing them needs a major Excel-library change |
| Independent penetration test or outside security review | Not done | The owner chose not to gate handover on it. Recommended within the first months |

### 6. Privacy and data (POPIA)
| Check | Status | Evidence |
|---|---|---|
| POPIA position presented to insurers | Owner states done | Owner's statement, 14 Dec 2026 |
| Upload contents | Insurer's responsibility | Owner's decision, 14 Dec 2026 |
| Personal values in reconciliation records kept apart and erased after retention | Done | `reconRls.test.ts` (retention sweep still erases values for every insurer) |
| Residency | Owner's decision | Render has no South African region; see `docs/LIMITATIONS.md` |

### 7. Deployment
| Check | Status | Evidence |
|---|---|---|
| Blueprint for the insurer service | Done | `render.insurer.yaml`; CI gate `render-blueprints.spec.ts` |
| Sample site unaffected | Done | `render.yaml` unchanged; sample tests and Playwright pass |
| Rollback | Ready | Redeploy the previous commit on Render. Migrations only add security policies; no data is changed or removed |

### 8. Operations and analytics
| Check | Status | Evidence |
|---|---|---|
| Health check | Done | `/api/health` reports `db_mode=postgres`, sign-in on |
| Error log and bug reports, self-hosted | Done | Ops screen (existing) |
| Usage analytics (screen steps, no personal data) | Done | Ops screen (existing) |
| Work analytics per insurer | Done | New: `/api/v1/analytics/activity`, Ops screen |
| Audit trail of every action | Done | Uploads now logged as `UPLOAD_STORED` on insurer services |

### 9. Handover and support
| Check | Status | Evidence |
|---|---|---|
| Feature list regenerated | Done | `docs/delivery/ClaimTrace-features.xlsx` and `APP_FEATURES.md` (78 features) |
| Delivery records regenerated | Done | `docs/delivery/ai-call-inventory.json`, `provenance.json`, `persistence-readiness.json`, `shipment-readiness.json` |
| Known limits written down | Done | Below and in `docs/LIMITATIONS.md` |

## Live insurer-mode run (14 Dec 2026, in the build sandbox)

Real PostgreSQL 17.11 with TLS and a private certificate authority, ClaimTrace connected as an ordinary
app account (`NOSUPERUSER NOBYPASSRLS`), `CLAIMTRACE_DATA_MODE=insurer`, `NODE_ENV=production`, sign-in on.

1. ClaimTrace started (`db_mode=postgres`). Three test insurers signed up.
2. Insurer one uploaded a CSV: 2 claims stored, 2 intake records frozen, labelled as insurer data.
3. After a restart, sign-in still worked and both claims were still there (from PostgreSQL).
4. Insurer two saw 0 of insurer one's claims; each saw only its own reconciliation records.
5. Insurer one's admin added a claim by hand (201). A finance user was refused (403).
6. Traffic-light routing ran on insurer one's own claims, with no sample scenarios mixed in.
7. Signed-out requests: 401 on every route tried.
8. A new insurer's workspace started empty, with no sample records, and showed region "not-stated" until set.
9. Database check: 29 of 29 tables have forced row-level security; with no insurer set, 0 rows are visible.
10. A server set to insurer mode without a database, a strong secret or a production build refused to start
    and listed all three problems, without echoing the secret.

## Known limits (written down, not blocking handover)

- Bank account check (AVS-R) and the policy feed are simulated until the insurer connects its own feeds.
  Screens say so.
- 30 features are marked "Works on sample data; unlocked for yours". On an insurer service they read only
  that insurer's records and start empty. They have not yet been checked one by one on insurer data.
- No independent penetration test or outside security review yet. No insurer has signed off the rules.
- Render's free database plan in the blueprints has limits, including expiry. Move to a paid database
  plan before insurers rely on it day to day (the owner's call; it costs money).
- Six moderate dependency advisories remain in the Excel library's writing path (see Security).
- The repository's CodeQL check fails because code scanning is switched off in the repository settings
  (owner's setting).

## Still needed from the owner

- Create the insurer service from `render.insurer.yaml` and set `DATABASE_URL` and `NAHASHIELD_REGION`.
- Optional: the AI settings, and `CLAIMTRACE_CLAIMS_AGENTS_URL` / `_KEY` for claims-agents.
- Deploy the sample site too if it should show this release (it still runs `5e0d568`).
