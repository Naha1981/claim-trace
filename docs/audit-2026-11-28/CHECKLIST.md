# ClaimTrace enterprise frontend audit - build checklist (28 Nov 2026)

Source: Thabiso's pasted audit (WhatsApp 11:46) + order 11:56 to build all six phases.
Status legend: DONE (with proof) / IN PROGRESS / NOT DONE. Every DONE links to proof (release, screenshot, CI run).

## Pilot-ready spec (Thabiso 29 Nov 06:04, branch `pilot-ready`, rollback tag `rollback-pre-pilot-ready`; NO merge/deploy without his fresh "Go sure" on the exact commit)
- [DONE] P0-1 PPR clock on SA business days, starts only when required documents complete, pause cap 2 business days, escalations once at 75%/4h/breach, neutral claimant draft, audit. Commit efb905df. Proof: server/pprClock.test.ts + 342-test gate.
- [DONE] P0-2 Approver from signed-in session everywhere; decline/reduce = 202 adverse-action proposal needing a different approver; 403 PROPOSER_CANNOT_APPROVE; body approver_id ignored. Commit 0da13028. Proof: workspaceApi.test.ts decision/adverse suites.
- [DONE] P0-3 Negative-NRV recovery approvals blocked (422 NEGATIVE_NRV_BLOCKED, write_off/internal_review exempt, audited) + Recovery Desk UI notice. Commit ae76aa0f. Proof: recoveryApi.test.ts 1.11+.
- [DONE] P0-4 No fake passes: identity/death/beneficiary/fraud checks return simulated+reason or data_gap, never passed. Commit 860d1fd1.
- [DONE] P0-5 Workspace records persist across restarts (write-through local store, quarantine on corrupt). Commit c9f4e224. Proof: workspacePersistence.test.ts + live double-boot check (claim survives pkill+reboot). Postgres for workspace records: follow-up, see docs/LIMITATIONS.md.
- [DONE] P0-6 Dev/prod render fixed: vault hashing is pure TS (no node:crypto in client). Commit 12613d50. Proof: known-answer + differential SHA-256 tests; dev server serves / and transforms vault.ts 200.
- [DONE] P0-7 Signup/tenant/user/role/TOTP-MFA: /api/v1/auth/{signup,login,login/mfa,logout,refresh,me}, admin user/role management tenant-scoped, persistence, Login (org card + MFA step) and /settings UI. Commits 7ca0065d, 351bd34a. Proof: identity.test.ts incl. RFC 4226 vectors + cross-tenant denial.
- [DONE] P0-8 CI gates: licence (no AGPL/BUSL/SSPL/NC), accusatory-wording scan, PII masking incl. bank accounts, evidence class+hash enforced, 9 compliance gate tests. Commit 8336bfdd. Proof: tests/ci-gates/compliance.spec.ts; npm run check:licenses / check:wording.
- [DONE] P1-1 address verification (7f899f36 API + d6e72c57 UI panel at /address-verification): adapter live|simulated|unavailable, Street View metadata before image, hashed evidence with class/provider/licence/attribution, data gaps with innocent explanations, proof-of-residence draft card (sends nothing), audit, persistence.
- [DONE] P1-2 telco SIM-swap/RICA (55921e0d): simulated adapter, CAMARA-ready, generalized fixtures, persistence.
- [DONE] P1-3 death corroboration (5642bd55): engine + POST /claims/:id/death-corroboration, 6 evidence groups, conflicts -> indicators + audit.
- [DONE] P1-4 consent/insurable-interest indicators (c1230c11): policyRisk engine (12 indicators, leads only) + endpoint; 387/387 tests.
- [DONE] P1-5 document and media forensics (f14dad91): PDF edit detection, dHash generation + Hamming cross-claim matching, date/serial/signature/balance checks, evidence class per finding, neutral wording; crossClaimMatching now Hamming-compares dHash values; browser dHash helper for evidence images. 391/391.
- [DONE] P1-6 agent + provider integrity scores (a6d50209): 6-component agent score + provider score, bands 85/70/50, leaderboards, innocent controls, never auto-blocks; score + leaderboard endpoints. 396/396.
- [DONE] P1-7 savings ledger (8b384c06): POST/GET /savings-ledger, /:id/confirm (Finance + sha256 receipt), /:id/reverse, statements build/list/freeze (frozen hash), Class A 100%/15%, Class B 50% credit with 7.5% on credited value (kept as-is, flagged Decision D1), C/D zero, protected zero-fee, double-count guard. 397/397.
- [DONE] P1-8 voice (19c2e860): local Vosk transcription wired (replaces cloud browser speech), PII redaction before preview, 12-command registry (PRD §11.2 list not in shared materials; registry built from app + 2026-11-27 catalogue, flagged), POST /voice/{transcribe,command,reply}, no raw audio stored. 401/401.
- [DONE] P1-9 agents API + group chat + browser tasks + integration auditor (c2154430): honest 14-agent registry (8 available/6 planned), structured chat + group chat with approval cards, CIPC/HPCSA browser tasks blocked-without-connector or simulated stop-before-submit, integration matrix. 402/402.
- [DONE] P1-9b remaining /v1 endpoints (923e8f21): PATCH /claims/{id} (narrow fields), GET /duplicate-checks(+{id}/audit), GET /appeals(/{id}), /api/v1/openapi.json. 403/403.
- [DONE] P2-1 scheduler per spec job list (8e39a377): server/scheduler.ts, 9 jobs (hourly PPR sweep; daily scoring + missing-docs; weekly duplicate + graph audits; monthly retrospective, finance pack, POPIA review, security review). Every output a draft; external effects approval-gated. GET /api/v1/ops/scheduler + POST .../scheduler/:jobId/run, tenant-scoped. Ops screen at /ops (bd41e3de). Proof: server/scheduler.test.ts.
- [DONE] P2-1 companion decision (8e39a377): CIPC/HPCSA browser tasks now clearly labelled SIMULATED PLACEHOLDER adapters (registerAdapter; CIPC_CONNECTOR=live/HPCSA_CONNECTOR=live flips to 503 live_unreachable, swap-ready for real register access). Per Thabiso 07:07:40 SAST on WhatsApp (message wamid.HBgLMjc2MTI5ODAzNzcVAgASGCBBQzY1MTJFMUIwNUU0Qzc3N0I5QzZCOTE1MkI0OEM2MgA=, author=user, [number removed]): "Put placeholders until we are able to get access".
- [DONE] P2-2 POPIA view (8e39a377): GET /api/v1/popia/view (consent coverage, retention by record category, breach-alert drafts with sending disabled, data-subject rights requests, PII masking by role) + /popia/requests lifecycle + /popia/breach-alerts + /popia/masking. Tenant-scoped, RBAC-gated. Proof: server/popiaApi.test.ts.
- [DONE] P2-3 perf proof (bd41e3de): scripts/perf-proof.mts, real timed run, 100k synthetic rows: ingest 171,160 rows/s (584 ms); 50 full duplicate checks over the 100k corpus avg 10.72 ms, worst 26 ms. Numbers recorded in docs/perf/PERF_PROOF.md from the actual run, re-runnable.
- [DONE] Test infrastructure, spec §5 (496a959d): @playwright/test under tests/e2e (smoke.spec.ts, 6 specs incl. /ops; caught+fixed a real OpsView field bug), tests/acceptance/packMap.ts + run-acceptance.mts (all 38 pack tests mapped; 14 spec-referenced tests run real suites + live API evidence probes into docs/acceptance/report/; 24 tests whose wording is not in the shared materials BLOCKED with reason per rule 9, flagged like PRD §11.2), docs/acceptance/TEST_MAP.md generated, final invariants asserted live 6/6 (wording, cross-tenant, no auto adverse action, audit, POPIA, finance trail), npm run test:e2e/test:acceptance/test:all, both wired into .github/workflows/ci.yml. 405/405 + e2e 6/6 + acceptance 14P/0F/24B.
- [DONE] docs/LIMITATIONS.md + docs/DEMO_SCRIPT.md (ab30b3f0): live/simulated/blocked register matching the integration matrix; 10-minute the pilot contact walkthrough on CLM-2026-00421 (R25,000 clean) and CLM-2026-00887 (R75,000 held; protected R75,000, saved R75,000, recovered R0).

## RC build order (Thabiso 13:04, audit-rc branch, proof per screen: phone light+dark)
- [DONE] Screen 1 - Navigation in 5 enterprise groups + Executive intelligence board (financial attribution waterfall: gross prevented - deductions = net attributable; outcome states cash received / still held / illustrative fee fields base-15%-adjustments-final; trust-status badges; all figures computed from the live sample ledger). Proof: RC preview screenshots rc-board-light/dark + rc-nav-light/dark, gates 257/257 tests + tsc + eslint + build green.
- [DONE] Screen 2 - Needs Your OK three-pane adjudication workstation (/needs-ok: queue ranked by deadline+rands with priority badges | evidence with what/why/exposure/timeline/source | decision panel with recommendation, innocent explanation, 5-step inspection sequence replacing the 10s countdown, authority line, reasoned decision required). Decisions record through the real POST /api/decisions into the visitor's isolated sample store (RBAC roles enforced). Proof: screenshots screen2-*.png; automated decide-flow pass in both themes (DECIDE-FLOW-OK); gates 257/257 + tsc + eslint + build. Contrast fix: active queue card no longer trips the light-mode filled-button override.
- [ ] Screen 3 - Case workspace tabs (overview, timeline, identity & death with 7-point matrix, relationships, geospatial, SIM/RICA/bank, documents, AI findings, human decisions, audit)
- [ ] Screen 4 - Savings ledger lifecycle states + Rand found page (12:05 order)
- [ ] Screen 5 - AI workforce runs (operations console, run detail fields)
- [ ] Screen 6 - Reports (executive briefing, forensic report, finance & assurance statement; every number links to source)

## refactoring-ui applied (source: github.com/edisonmbli/refactoring-ui-skill, MIT licence, attribution in NOTICE)
- [DONE] AI Workforce console: pending approvals ranked first, runs as quiet rows opening detail in place, engineering metrics behind a disclosure, no terminal theatrics.
- [DONE] Savings Ledger + Rand found: state cards with big figures first, bridge as plain arithmetic lines, ledger detail behind a disclosure; costs visually de-emphasised vs savings; exact cents where money is stated.
- [DONE] Case Workspace: one case per screen with tabs for focus; quiet record rows with text-labelled state chips (never colour-only); details behind the inspector instead of dense pages; matrix table scrolls horizontally under the fold on phone.
- [DONE] Needs Your OK: one primary action (record decision) with two secondary; emphasis by de-emphasis (queue cards quiet, selected outlined not filled); inspection sequence as grouped checklist; measure kept under 75ch; no colour-only signals (priority badges carry text labels).
- [DONE] Executive Board + navigation: hierarchy via one primary figure (net attributable) with de-emphasised secondary legs; section titles as small tracked labels; three text colours only; group spacing exceeds item spacing; no grey text on coloured backgrounds; tokens drawn from the existing project scale (no new deps). Before/after: before = flat Savings hero (screenshots 101800/101819 set), after = rc-board/rc-nav set.

## Phase 1 - Critical UX defects
- [DONE] Route registry defect: /investigator and /see-worked-case-example (incl. nested case route) missing from the parser's valid list; reload/back/forward falls to overview. One route source of truth consumed by parser and navigation.
- [DONE] Public map page shows private-tool sign-in error -> clean "signed-in reviewer tool" card with guided-sample link (HostedExecutionPanel visitor state; commit 37aecd6d).
- [DONE] AI page broken/unexplained for visitors (his 11:48 order): sample files built in, sign-in collapsed, voice commands work (37aecd6d).
- [ ] Four distinct capture states wording on map page: captured locally / downloaded / submitted for review / sealed in Evidence Vault.
- [ ] Lead cards show real status and next action instead of one generic Review badge (RelationshipGraph leads).
- [ ] Interactive graph: clickable nodes/edges, zoom, pan, reset, legend, neighbour-limit note (mockup for Go+Sure first? NO - his 11:56 order builds it on the RC branch).
- [ ] Remove duplicate/confusing actions.

## Phase 2 - Core workspace redesigns (RC branch)
- [ ] Relationships: three-panel workspace (search/filters | interactive graph | selected entity/evidence), leads queue at bottom, right panel becomes drawer on small screens.
- [ ] Address Evidence: focused evidence workspace, compact collapsed gallery, title "Public Map Context Review".
- [ ] Claims investigation workspace.
- [ ] Evidence Vault workspace.
- [ ] Move death verification into claims verification workflow; move DB/methodology detail into a system-information view.

## Phase 3 - Design system (RC branch)
- [ ] Design tokens: consolidate to ClaimTrace namespace (forest-green identity kept); WCAG AA checks.
- [ ] Typography consolidation: Inter UI + JetBrains Mono for ids/hashes; retire DM Sans / Plus Jakarta Sans declarations.
- [ ] Component standards: spacing scale, input/button heights, radii, borders; tables where tables communicate better.
- [ ] Semantic colour discipline; never colour alone for risk.
- [ ] Reduced-motion preserved; no decorative animation.

## Phase 4 - Enterprise UX (RC branch)
- [ ] Case-centred pattern across Claims/Evidence/Relationships/Consent/Investigation/Recovery (record header + 5-step progression).
- [DONE] Grouped navigation (5 groups per 12:06 alignment review: Overview / Claims Operations / Investigation Intelligence / Financial Recovery / Governance & Control) - RC preview rc-nav-light/dark.png. Still open: remove redundant map buttons from headers.
- [ ] Global search for claims, entities, evidence refs; consistent filters; last-updated timestamps.
- [ ] Meaningful empty states; confirmation dialogs; unsaved-changes indicators; activity history with named reviewer; persistent synthetic/simulated/verified indicator.
- [ ] Keyboard operation: graph, tables, menus, dialogs, forms; clickable rows keyboard-accessible.

## Phase 5 - Engineering quality
- [DONE] ESLint actually runs in CI (bug rules + react-hooks; typescript 6.0.3 for parser compat; 0 errors, warnings only) - commit 37aecd6d, ci.yml "ESLint" step.
- [ ] Playwright browser regression: route refresh (incl. /investigator deep link), theme switch, claims search, open relationship, inspect evidence, capture map, module navigation, keyboard nav. Minimum per parent 11:46: route refresh + theme switch.
- [ ] Refactor compressed components: RelationshipGraph.tsx, PublicMapPreview.tsx, HostedExecutionPanel.tsx (split, separate logic/presentation).
- [ ] CSS consolidation (retire --ns-* experiments into --ct-* tokens).
- [ ] Performance: LCP/INP/CLS measured on the deployed app; lazy-load MapLibre/heavy modules where justified.

## Phase 6 - Final presentation
- [ ] Consistent demonstration data; demo/authenticated experiences properly separated.
- [ ] Executive overview review; clear system limitations.
- [ ] Full screenshot QA set (phone + desktop, light + dark, every screen) sent for Go + Sure before RC merges to main.

## Standing release rules (apply to every release)
- Rollback tag = current main at merge time, freshly tagged.
- Cold phone-width (400px) first frames, light and dark, attached to the report.
- Old-name grep on pre-boot HTML/meta/titles/static pages: NahaShield, sandbox, Demo.
- Free/open-source only; SAMPLE labels; live connectors off; no real data.

## Additions from 12:03 review (parent-relayed, Thabiso 12:03)
- [ ] Per-claim Class A/B/C tag in the live ledger (today: only in the worked-example fee model) — free/open-source, SAMPLE labels
- [ ] Exportable FSCA compliance report (PDF) from the compliance screen
- [x] Approval gate wording kept as is (decision: no change)
- Rule: never claim WORM or Merkle unless actually built (vault = SHA-256 hash chain, SQLite-backed)

## Addition from 12:05 (Thabiso via parent: "Make sure this software archives that. RAND FOUND IN THEIR OWN CLAIMS AND THAT WE CAN PROTECT.")
- [ ] One-page "Rand found" summary per insurer dataset: total rand found, rand protected/recoverable, claims list with evidence; sealed in the evidence vault; archived with date; exportable as PDF; headline number on the Savings/Value screen. SAMPLE labels on sample data, integer cents, no fake real-insurer claims. (Build approved 12:05; merge still needs Go+Sure on the tested candidate.)

## Additions from 12:06 review ("Aligning the NahaShield forensic architecture with ClaimTrace's enterprise design") — Thabiso: "i really want everything build". Same RC, build everything buildable, free/open-source, honest labels. Merge only after Go+Sure on tested RC.
- [ ] Navigation in 5 groups: Overview; Claims Operations (Intake, Needs Your OK, Claims Review); Investigation Intelligence (Case Workspace, Relationship, Geospatial, SIM/RICA/Bank signals); Financial Recovery (Savings Ledger, Recovery Desk, Reconciliation); Governance & Control (AI Workforce, Evidence & Provenance, Regulatory Intelligence, Audit & Assurance, Reports & Board Briefings). Slide deck becomes a generated report, not primary nav.
- [ ] Executive board as financial waterfall with transaction drill-down; fee base/percentage/adjustments as separate fields; all figures labelled sample.
- [ ] Needs Your OK as 3-pane workstation (queue / evidence / decision panel) with card questions (what happened, why flagged, source, innocent explanation, value, decision, who has authority). Replace any countdown idea with an inspection sequence (open evidence, review findings, alternative explanation, reasoned decision, second approval where policy requires).
- [ ] Case Workspace tabs: overview, timeline, identity and death (matrix as structured records, applicability by policy), relationships, geospatial, SIM/RICA/bank, documents and evidence, AI findings, human decisions, audit history. Contextual Evidence Inspector.
- [ ] Savings Ledger: financial lifecycle states (potentially protected, human-confirmed, recovery initiated, cash received, bank reconciled, fee settled), per-transaction traceability, ledger variance vs bank reconciliation variance separate; backtest never shown as live.
- [ ] AI Workforce: agent directory, run queue, run detail pages, technical ops panel separate; honest agent count from the real registry (no unearned "12").
- [ ] Trust-status badge system everywhere: Synthetic, Simulated, Pending, Source received, Integrity checked, Corroborated, Human confirmed, Reconciled, Approved, Settled, Unverified.
- [ ] Wording corrections: PRECCA s34 = "Reporting and Referral Workflow"; remove LTIA s59 as current control; "Evidence integrity verified, prepared for independent legal review"; FSCA output = "Regulatory Readiness and Evidence Assessment"; retention by record category, not blanket 7 years.
- [ ] Three role views, with server-side permissions if feasible.

## Insurer hand-off prerequisites (Thabiso 29 Nov 07:32 "The app doesn't have analytics and reporting bugs capabilities", 07:33 "We cant ship a software to an insurance company without all these"; branch insurer-handoff-observability, based on fix 80d19671; NO merge/deploy without fresh Go sure on the tested commit)
- [x] Railway deploy fix (80d19671): bun.lock regenerated with Bun 1.4.4 for @playwright/test (+ license-checker transitive pin corrections); bun install --frozen-lockfile passes; npm ci/build/405 tests/prod boot with build hash C5gyrwgX all verified. Awaits Go sure naming 80d19671.
- [x] Self-hosted error logging + admin view (observabilityApi.ts, Ops screen section, client window.onerror/unhandledrejection wiring, server 500 capture with hashed stacks). Proof: server/observabilityApi.test.ts suite 1.
- [x] Privacy-safe usage analytics (allowlisted events, PII rejection 422, daily-hashed sessions, admin summary, tenant-scoped). Proof: suite 2.
- [x] In-app Report a bug with screenshot (summary/steps/severity/PNG-JPEG <=2MB hashed, evidence class user_report, masking, admin triage). Proof: suite 3 + Playwright modal e2e (7/7).

## Final gates (all passing)

- [DONE] Route refresh + theme-switch regression on all seven routes ('/', needs-ok, case-workspace, savings-ledger, rand-found, ai-ops, reports) in both initial themes: hard reload clean, theme toggle switches body background, zero page errors (scripts/rc-final-gates.cjs: 14/14 REGRESSION-OK).
- [DONE] Full-screen text contrast sweep at 390px in both themes on all seven routes: every unique foreground/background colour pair measured from computed styles, WCAG 4.5:1 for body text and 3:1 for large text. 14/14 CONTRAST-OK (up to 30 unique pairs per route-theme), zero failures.
- [DONE] Hosted RC preview, free: https://naha1981.github.io/claim-trace/ (GitHub Pages on this repo, branch preview-pages, built with VITE_STATIC_PREVIEW). State reads come from a bundled snapshot of the seeded sample data (data/state.json); writes are simulated with clearly synthetic receipts (STATIC-PREVIEW-RECEIPT / STATIC-PREVIEW-REPORT) so every control responds. Verified live: all six screens render from the snapshot in light and dark at 390px with zero page errors; deep link /claim-trace/needs-ok renders via the 404 fallback. Known static limits: legacy routes that call their own live APIs (/network graph, /leakage scan uploads, workforce file checks, maps) show their error/empty states; the six audit screens are fully tappable. Deploy script: scripts/deploy-pages.sh.

## Release record

- [DONE] RELEASED to production 2026-11-28 ~13:53 SAST on his verified "Go sure" (WhatsApp wamid ...QzlFNTVBNjdEQkM1Nzg3RjQ4NUVBRUU3QkREREE3RQA=, author=user, [number removed], answering the d0c98fb5 presentation): main fast-forwarded c985d4cc -> d0c98fb5, nothing added after the approved commit. Rollback tag: rollback-2026-11-28-pre-audit-rc = c985d4cc.
- [DONE] Live proof on claimtrace.nahalabs.co.za (build CLAM5GTW): all six screens + Executive Board, cold 400px, light AND dark - 14/14 render + hard-refresh + theme-switch + zero console errors (scripts/rc-live-verify.cjs).
- [DONE] Go+Sure pack: every screen (18 routes) x phone 390px + desktop 1280px x light + dark, captured against the live released build - 72/72 in docs/audit-2026-11-28/screenshots/pack/, zero page errors.
