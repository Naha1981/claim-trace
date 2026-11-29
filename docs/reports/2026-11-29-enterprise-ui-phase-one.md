# Enterprise UI — phase one

Date: 2026-11-29. Synthetic verification only.

## Delivered in the existing application

- Shared NahaShield shell: olive identity, light and navy/dark tokens, a 56px desktop navigation bar, 240px expanded sidebar and 52px icon rail, responsive mobile drawer, two navigation groups, current-page semantics, existing alerts and export actions.
- Self-hosted IBM Plex Sans Latin fonts from the locked npm dependency; the new shell does not require a remote font service.
- Local module search using Cmd/Ctrl+K or `/`, text filtering, arrow selection, Enter navigation, Escape dismissal, outside-click dismissal and explicit no-match feedback. This searches destinations, not claimants, documents or providers. All existing module destinations remain available.
- Account display reads the stored session and responds to auth/storage events rather than inventing an executive identity. View-role labels do not grant authorization.
- Executive board: ledger-derived net attributable value, bank-reconciled cash, agreed repayment plans and rows awaiting dual sign-off. A breakdown shows protected value plus avoided spend less review and legal costs.
- Net value may be negative. Cash, plans, order values and backtest opportunities remain independent; they are not summed as separate recovery pools. Removed the inferred “still held” balance and the default illustrative 15% fee card. Neither represented an approved escrow balance or commercial invoice.

## Main paths

- `src/components/LayoutShell.tsx`: navigation, theme, account, alerts and shared frame.
- `src/components/ModuleCommandSearch.tsx`: local accessible combobox and keyboard handling.
- `src/enterprise.css`: enterprise tokens and scoped shell/board styles, loaded after legacy CSS.
- `src/components/ExecutiveBoard.tsx`: value cards, financial attribution and measurement boundaries.
- `src/lib/engine/executiveValue.ts`: pure attribution calculation with three new tests.
- `tests/browser/enterprise-shell.spec.ts`: four added browser checks and desktop/mobile screenshots in both themes.

## Measured validation

Final `npm run check` under Node 24.13.0 passed:

- TypeScript: pass.
- ESLint: zero errors, eight existing warnings outside these changes.
- Dependency audit: zero reported vulnerabilities.
- Automated engine/server/tool/workflow tests: 365 passed, zero failures or skips.
- Production build: pass.
- Browser suite: 50 passed (the existing 46 plus four new tests). Existing coverage includes route refresh at 1440px/390px, synthetic login/tenant continuity, upload and exact-byte evidence download, vault tamper/restore and provider-unavailable feedback.
- Added checks exercise command-search filtering and keyboard/pointer navigation, native Escape-key handling, empty states, sidebar collapse and active routes, mobile navigation, and financial state labels at 390px/1440px in light/dark themes.
- Reviewed the generated desktop light/dark and mobile light screenshots. Browser screenshot artifacts remain ignored, not committed as application assets.

During development the added tests exposed native search Escape clearing that reopened the menu; Escape now prevents the native clearing event. Test locators were also scoped to the module listbox rather than unrelated page select options. The final full run passed after these fixes.

## Scope and remaining work

This is the shared-shell and Executive Value Board phase, **not completion of all 21 supplied screen designs**. Existing casework, graph, evidence, recovery and reporting implementations remain in place with their existing actions and approval controls. Detailed screen-specific redesigns and unsupported integrations remain future work.

No SARB/bank feed, WhatsApp dispatch, payment execution, OAuth connection, certification, legal assurance, residency verification or compliance percentage was invented or marked verified. No live claimant data was used. The sample UI is not client acceptance or live-claims approval.

No backend/auth/storage behavior was changed in this phase. PostgreSQL/TLS and packaged runtime results in the earlier release-candidate report describe that earlier revision; they were not rerun here. The previously delivered archive for revision `2e6b8aab21337f0ba8d91bb82a1c13f9af3434d9` predates this UI and has not been replaced. Build a fresh, reviewed release archive before deploying these changes. No production deployment, DNS change, purchase, external message or PR merge was performed.
