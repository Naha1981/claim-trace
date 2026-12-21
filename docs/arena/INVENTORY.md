# UX v2 inventory (slice 0)

Measured on `79f3bc7` (main, #121). Everything below is behind the switch `CLAIMTRACE_UI_V2` (default **off**).
With the switch off, every screen is exactly what it was before.

## How the switch works

| Who | How | Effect |
|---|---|---|
| Hosting owner | `CLAIMTRACE_UI_V2=on` on the web service, then redeploy | New screens for everyone |
| One person, one browser | add `?ui=v2` to the address (back with `?ui=v1`) | Preview in that browser only |
| Server | `GET /api/ui-flags` → `{ui_v2:'on'\|'off'}`, `no-store` | Read by `src/components/v2/flag.ts` |

The switch changes how screens look. Who may see or do what is still decided by the server on every request.

## Screens

| Design | Route | v2 component | Old screen (still used when off) |
|---|---|---|---|
| 01/02 Sign-in, create organisation | `/login` | `v2/AuthScreen.tsx` | `LoginView` |
| 03 Empty queue | `/` (signed in, no claims), `/claims` | `v2/ClaimsScreen.tsx` `EmptyQueue` | `HomeView` / `ClaimsPreviewView` |
| 04 Import and mapping | `/intake` | `v2/ImportScreen.tsx` + `importModel.ts` | `IntakeView` |
| 05 Daily Triage | `/` | `v2/TriageScreen.tsx` | `HomeView` |
| 06 Route list | `/claims?route=` | `v2/ClaimsScreen.tsx` `RouteList` | `ClaimsPreviewView` |
| 07/09 Workspace (red, amber) | `/case-workspace?claim=` | `v2/WorkspaceScreen.tsx` | `CaseWorkspaceView` |
| 08 Supporting evidence | drawer in the workspace | `v2/EvidenceDrawer.tsx` | `FindingEvidencePanel` |
| 10 Green report | `/case-workspace?claim=` (green) | `WorkspaceScreen` `GreenReport` | `ClaimReportView` |
| 11 Not fully assessed | `/case-workspace?claim=` (not assessed) | `WorkspaceScreen` `NotAssessed` | `ClaimReportView` |
| Print / PDF | `/claim-report?claim=` | unchanged printable report, opened from "Download PDF dossier" (audited) | same |
| Every other page | as before | old page inside the new frame (`v2/Shell.tsx`) | `LayoutShell` |

The frame is chosen in `LayoutShell` (`LayoutShellV1` is the untouched old frame). It applies the
same two gates as before: Admin & Connections role gate, and the AI-agents switch.

## Server additions (all additive)

| Route | Purpose | Roles | Audit |
|---|---|---|---|
| `GET /api/ui-flags` | switch state | anyone | – |
| `POST /api/v1/claim-routing/claims/:ref/manual-verifications` | person logs a manual check (reference, verifier, date, confirmation file SHA-256) | `red_review_act` / `amber_review_act` | yes; refusals `security.routing_action_denied` |
| `POST /api/v1/claim-routing/claims/:ref/corrections` | logged correction of a value read | same | yes |
| `POST /api/v1/claim-routing/ui-audit` | export CSV, download PDF, print, copy draft | signed in | `ui.<action>`, `sent_anywhere:false` |
| `GET /api/v1/claim-routing/claims/:ref` | adds `manual_records` and `timing` (policy dates with their source) | as before | read-audit as before |
| `POST /api/intake/store-file` | optional `x-column-mapping` header: the person-confirmed mapping; bad mapping → 400 `MAPPING_INVALID` | as before | as before |

None of these changes a light, a count, an assessment, a catalogue default or `inputs_sha256`.
No database migration: manual records live with the routing state (same persistence as reviews).

## Honesty rules enforced in code and tests

- One status vocabulary: PASS / MISMATCH / REVIEW / MISSING / NOT CHECKED / UNAVAILABLE / NOT CONNECTED / N/A, always icon plus word (`v2/Status.tsx`).
- A simulated result is never PASS (`stateOfCheck`). External checks show NOT CONNECTED unless a person logged a manual record.
- Mockup figures (R 518 375, R 572 000, R 290 000, R 612 000, R 320 000) and `CLM-SYN-` are not written anywhere in `src/components/v2`; a test fails if they are.
- "(Demo)" and "Synthetic data, no real people" only on the sample workspace; a real organisation sees "Authorised workspace. No external APIs connected".
- Record payment stays disabled with a reason unless the server grants `record_payment`.
- The claimant draft is a template, never sent; copying it is audited.

## Tests

- `src/lib/routing/uxV2.test.ts` (14): switch, honest states, 16 sections, manual-record-only PASS, missing items and draft, rand/time, menu, import mapping, icon+word status, frame demo label, no hard-coded figures, no emerald/Verified, evidence rule list matches the server.
- `server/uiFlags.test.ts`, `server/claimRoutingManualRecords.test.ts` (5), `server/uploadStoreMapping.test.ts` (3).

## Rollback

Turn the switch off (`CLAIMTRACE_UI_V2` unset or `off`) and redeploy: the old screens return, the
new API routes stay harmless. Full rollback: revert the PR; no data migration to undo.
