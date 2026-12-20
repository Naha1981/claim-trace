# P0: every route and where the menu shows it today

Baseline: `main` @ `637061d`. Generated from the code (`ROUTE_REGISTRY` in `src/routes.ts`, `NAV_SECTIONS` in `src/navigation.ts`), not typed by hand.

## Totals

- **70** entries in `ROUTE_REGISTRY`.
- **61** pages in the menu model, in **7 groups**: 5 main groups, Admin & Connections (sidebar footer) and Help.
  - 31 can be opened from the sidebar, a group's tab row or the Help menu.
  - 29 can only be opened from search (`ModuleCommandSearch`) or links inside screens.
- **10** registry entries are old addresses. Each one opens a current page, so none is orphaned.
- One menu page, `/ai-agents/hub`, is not a separate registry entry. It is served by the `/ai-agents` prefix entry.

Groups:
- Daily Triage (primary, 10 pages)
- Claims & Case Workspace (primary, 14 pages)
- Portfolio Intelligence (primary, 6 pages)
- Recovery (primary, 5 pages)
- Board & Finance (primary, 9 pages)
- Admin & Connections (footer, 13 pages)
- Help (help, 4 pages)

Old addresses that the browser redirects (`LEGACY_ALIASES`, private to `src/routes.ts`, not exported):

| Old address | Goes to |
|---|---|
| `/workforce` | `/ai-agents/team` |
| `/regulator-proof` | `/proposed-internal-controls` |

The other old addresses (`/ai-ops`, `/ai-chat`, `/browser-agent`, `/investigator`, `/manager`, `/hub`, `/agent-operations`, `/map-check`) are resolved by `canonicalRoute()` in `src/navigation.ts`.

## Every route

"Group tab row" means the page has `tab: true` in its group. "Search and links only" means it has no tab and is not a group home.

| # | Route | Menu label | Group | Where it shows today |
|---|---|---|---|---|
| 1 | `/` | Daily Triage | Daily Triage | Sidebar item (group home) |
| 2 | `/executive` | Executive board | Board & Finance | Group tab row |
| 3 | `/risk-radar` | Risk Radar | Portfolio Intelligence | Group tab row |
| 4 | `/inquiries` | Inquiries & WhatsApp | Daily Triage | Search and links only (not on a tab row) |
| 5 | `/bank-reconciliation` | Bank reconciliation | Recovery | Group tab row |
| 6 | `/legal-escalation` | Legal escalation | Recovery | Group tab row |
| 7 | `/dispatch` | Dispatch centre | Recovery | Group tab row |
| 8 | `/finance` | Finance & invoices | Board & Finance | Search and links only (not on a tab row) |
| 9 | `/document-studio` | Document studio | Board & Finance | Search and links only (not on a tab row) |
| 10 | `/document-intelligence` | Document intelligence | Claims & Case Workspace | Search and links only (not on a tab row) |
| 11 | `/intake` | Intake | Daily Triage | Search and links only (not on a tab row) |
| 12 | `/ops` | Scheduled checks | Admin & Connections | Search and links only (not on a tab row) |
| 13 | `/needs-ok` | Needs Your OK | Daily Triage | Group tab row |
| 14 | `/claim-report` | Evidence report | Claims & Case Workspace | Search and links only (not on a tab row) |
| 15 | `/case-workspace` | Case Workspace | Claims & Case Workspace | Sidebar item (group home) |
| 16 | `/finding-reviews` | Finding reviews | Daily Triage | Group tab row |
| 17 | `/forensic-desk` | Forensic Intelligence Desk | Claims & Case Workspace | Search and links only (not on a tab row) |
| 18 | `/external-research` | External Intelligence & Evidence Research | Claims & Case Workspace | Search and links only (not on a tab row) |
| 19 | `/claim-intelligence` | ClaimTrace Intelligence | Claims & Case Workspace | Search and links only (not on a tab row) |
| 20 | `/ai-ops` | — | — | Old address: opens `/ai-agents` |
| 21 | `/reports` | Board & Assurance Pack | Board & Finance | Group tab row |
| 22 | `/value-evidence` | Evidence & value | Board & Finance | Search and links only (not on a tab row) |
| 23 | `/savings-ledger` | Board & Finance | Board & Finance | Sidebar item (group home) |
| 24 | `/rand-found` | Rand found | Board & Finance | Search and links only (not on a tab row) |
| 25 | `/verification-costs` | Verification costs | Board & Finance | Search and links only (not on a tab row) |
| 26 | `/data-sources` | Data sources | Admin & Connections | Group tab row |
| 27 | `/claims` | Claims queue | Daily Triage | Group tab row |
| 28 | `/investigator` | — | — | Old address: opens `/case-workspace` |
| 29 | `/network` | Relationship map | Portfolio Intelligence | Group tab row |
| 30 | `/annotate` | Evidence annotation | Claims & Case Workspace | Search and links only (not on a tab row) |
| 31 | `/leakage` | Portfolio Intelligence | Portfolio Intelligence | Sidebar item (group home) |
| 32 | `/six-month-check` | Six-month check | Portfolio Intelligence | Group tab row |
| 33 | `/before-payout` | Before payout | Daily Triage | Group tab row |
| 34 | `/claimant-portal` | Claimant portal | Daily Triage | Search and links only (not on a tab row) |
| 35 | `/ai-governance` | AI governance | Admin & Connections | Search and links only (not on a tab row) |
| 36 | `/manager` | — | — | Old address: opens `/` |
| 37 | `/recovery` | Recovery | Recovery | Sidebar item (group home) |
| 38 | `/vault` | Evidence vault | Claims & Case Workspace | Group tab row |
| 39 | `/intake-snapshot` | Intake snapshot | Daily Triage | Search and links only (not on a tab row) |
| 40 | `/reconcile` | Close & reconcile | Daily Triage | Search and links only (not on a tab row) |
| 41 | `/proposed-internal-controls` | Proposed internal controls | Admin & Connections | Search and links only (not on a tab row) |
| 42 | `/consent` | Consent | Admin & Connections | Search and links only (not on a tab row) |
| 43 | `/compliance` | POPIA & audit | Admin & Connections | Group tab row |
| 44 | `/workforce` | — | — | Old address: browser redirects to `/ai-agents/team` |
| 45 | `/regulator-proof` | — | — | Old address: browser redirects to `/proposed-internal-controls` |
| 46 | `/tools` | Connected accounts | Admin & Connections | Search and links only (not on a tab row) |
| 47 | `/login` | Sign in | Admin & Connections | Search and links only (not on a tab row) |
| 48 | `/settings` | Admin & Connections | Admin & Connections | Sidebar footer (group home) |
| 49 | `/address-verification` | Address check | Claims & Case Workspace | Search and links only (not on a tab row) |
| 50 | `/sim-rica` | SIM swap & RICA check | Claims & Case Workspace | Group tab row |
| 51 | `/rooms` (prefix) | Investigation rooms | Portfolio Intelligence | Group tab row |
| 52 | `/hub` | — | — | Old address: opens `/ai-agents/hub` |
| 53 | `/agent-operations` | — | — | Old address: opens `/ai-agents/hub` |
| 54 | `/checks` | Risk scores & forensics | Claims & Case Workspace | Search and links only (not on a tab row) |
| 55 | `/tenant` | Sample sign-in | Help | Group tab row |
| 56 | `/rule-checks` | SIM, RICA, mule rules | Claims & Case Workspace | Search and links only (not on a tab row) |
| 57 | `/map-preview` | Map check | Claims & Case Workspace | Search and links only (not on a tab row) |
| 58 | `/case-desk` | Case and recovery desk | Recovery | Group tab row |
| 59 | `/acceptance` | Acceptance map | Help | Group tab row |
| 60 | `/retro-audit` | Six-month audit | Portfolio Intelligence | Search and links only (not on a tab row) |
| 61 | `/document-forensics` | Document forensics | Claims & Case Workspace | Group tab row |
| 62 | `/value-board` | Financial Ledger & Sign-off | Board & Finance | Group tab row |
| 63 | `/browser-agent` | — | — | Old address: opens `/ai-agents` |
| 64 | `/connected-agents` | Connections | Admin & Connections | Group tab row |
| 65 | `/voice` | Voice commands | Help | Search and links only (not on a tab row) |
| 66 | `/ai-chat` | — | — | Old address: opens `/ai-agents` |
| 67 | `/map-check` | — | — | Old address: opens `/address-verification` |
| 68 | `/see-worked-case-example` (prefix) | Worked example | Help | Help menu (group home) |
| 69 | `/owner` | Platform owner | Admin & Connections | Search and links only (not on a tab row) |
| 70 | `/ai-agents` (prefix) | AI agents | Admin & Connections | Group tab row |
