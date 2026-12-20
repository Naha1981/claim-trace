# P0: PR #112 review (OpenMausBot runtime)

PR: #112 `feature/lawrence-openmausbot-runtime` → `main`. Head `32243c4`, 70 commits, opened 20 Dec 2026, still open.
Reviewed against `main` @ `637061d` on 20 Dec 2026. I read the diff; I did not run the branch.

## 1. The plan's description of #112 does not match the PR

PLAN.md §6 says #112 changes about 51 files (+1,860 / −1,300), rewrites the navigation into eight sections, rewrites `CaseWorkspaceView.tsx` and deletes `tests/ci-gates/lawrence-screen-design.spec.ts`. **None of that is #112's own work.**

- #112 branched from `fae2045` (#111). After that, `main` gained 4 commits on 20 Dec:
  - `348dcb6` "Redesign ClaimTrace operational screens": navigation, `LayoutShell`, `CaseWorkspaceView`, `design.css`, `triage.css`, and it **adds** `lawrence-screen-design.spec.ts`;
  - `e210ae2`, `24a64a3`, `637061d`: Evidence Vault claim binding (adds `server/evidenceClaimBinding.ts` and its test).
- Comparing the old branch directly with today's `main` makes `main`'s new work look like #112 is deleting it. That comparison gives exactly the plan's numbers: 51 files, +1,863 / −1,297, with 3 "deleted" files (`lawrence-screen-design.spec.ts`, `evidenceClaimBinding.ts`, `evidenceClaimBinding.test.ts`).
- **#112's own changes:** 23 files, **+1,521 / −43**.
  - It does **not** touch `src/navigation.ts`, `src/routes.ts`, `LayoutShell.tsx`, `design.css` or `triage.css`.
  - It adds 3 lines to `CaseWorkspaceView.tsx` (a "Back to traffic-light triage" button).
  - It deletes no test.

**Effect on the plan:** the instruction "leave out its navigation rewrite, its CaseWorkspaceView rewrite and its deleted tests" has nothing to remove. The real risks are different (section 4).

## 2. What #112 changes (its own diff)

| Area | Files | What it does |
|---|---|---|
| Server bridge | `server/openmausbotMcp.ts` (+248, new), `server/agentsApi.ts` (+205) | Starts an external `openmausbot mcp` program (`child_process.spawn`). It reads the runtime's health, bots and models; creates bots and conversations; sends tasks; and reads task status. 7 new routes under `/agents/openmausbot/*`. Each call writes an audit row. |
| Settings | server environment only | `CLAIMTRACE_OPENMAUSBOT_TENANT`, `_URL`, `_TOKEN`, `_MCP_COMMAND` (default `openmausbot`), `_MCP_TIMEOUT_MS`, `_ALLOW_PRIVATE_HTTP`. It connects only when the configured tenant equals the signed-in tenant. The token stays on the server. |
| Task gate | `agentsApi.ts` | Sending tasks is refused unless **both** `CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED=true` and `CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED=true`. Off by default. |
| Screen | `src/components/agentOps/OpenMausBotWorkspace.tsx` (+556, new), `agentOps.css` (+102) | "Connected runtime" page at `/ai-agents/openmausbot`. |
| AI agents landing | `AIAgentsView.tsx` | **`/ai-agents` now opens the OpenMausBot page by default.** The rules assistant moves to `/ai-agents/assistant`. |
| Practice browser | `AIAgentsView.tsx`, `ExecutionPanel.tsx` | Removes the synthetic `BrowserAgentLab` from the Execution screen; a link to the connected runtime replaces it. The component file itself stays. |
| Evidence report | `ClaimReportView.tsx` (+11/−7), `claim-report.css` (+10) | Link from the report to the claim in Case Workspace, and back to triage. |
| Case Workspace | `CaseWorkspaceView.tsx` (+3) | "Back to traffic-light triage" button. |
| Lint fix | `server/sampleBook.ts`, `server/sampleBook.test.ts` | Merges duplicate imports. This fixes 2 of the 3 ESLint errors on today's `main`. |
| Tests | `server/openmausbotMcp.test.ts` (+40, new), `server/agentsApi.test.ts` (+37), `tests/e2e/openmausbot-workspace.spec.ts` (+164, new) | New tests. |
| Edited tests | `tests/e2e/assistant.spec.ts`, `tests/e2e/assistant-register-checks.spec.ts` | Only the address changes from `/ai-agents` to `/ai-agents/assistant`, because the landing moved. No assertion removed or weakened. |
| Docs | `docs/agents/OPENMAUSBOT_INSURER_CONNECTION.md` (new) and 5 delivery files | Setup guide and regenerated hashes. |

## 3. State of the PR

- **CI on its head `32243c4` is red:** `test` and both PostgreSQL jobs fail. On this branch history, the PostgreSQL failure comes from `main` (see P0-BASELINE.md). Whether its own new tests pass is unknown until it is rebased on a green `main`.
- **Merging into today's `main`** conflicts in 2 files: `src/components/claim-report/ClaimReportView.tsx` and `claim-report.css` (checked with `git merge-tree`).
- The PR body itself says it was not run locally and must not be treated as validated.

## 4. Real risks, if parts are brought in

1. **It changes the default AI screen.** EXECUTION_PLAN P9a says "rules-only stays the default". #112 makes the OpenMausBot page the default for `/ai-agents`. With no runtime connected, the default screen becomes a "not connected" page. P9a should keep `/ai-agents` on the rules assistant and add OpenMausBot as its own entry.
2. **It starts an external program.** The program name comes from a server setting, and that program is not one of the repo's dependencies. Before P9a: confirm the upstream OpenMausBot CLI version, licence (Apache-2.0 notices) and security, and fix the program name rather than letting a setting choose any command.
3. **One tenant per deployment.** The bridge binds one insurer tenant through a server setting. A server shared by several organisations can only connect one of them.
4. **The practice browser is removed** from the Execution screen. A deployment without OpenMausBot loses that demo. That is a product choice; it doesn't affect claims.
5. **No route or navigation change**, so it doesn't conflict with P2. P2 will decide where the page sits (Intelligence → Assistant).

## 5. Worth keeping for Track B (P9a)

- `server/openmausbotMcp.ts` and its test: config parsing, tenant match, token kept on the server, timeouts, private-HTTP guard.
- The `/agents/openmausbot/*` routes in `agentsApi.ts`, with the two-flag task gate and audit rows.
- `OpenMausBotWorkspace.tsx`, its CSS and `tests/e2e/openmausbot-workspace.spec.ts`.
- The duplicate-import fix in `sampleBook.ts` (small, and it helps make `main` green).
- Optional: the triage ↔ report ↔ case links. This needs a deliberate merge against `main`'s redesigned report.

**Leave out:** the change of the `/ai-agents` default and the removal of `BrowserAgentLab`, unless you decide otherwise.

## 6. Decision needed from you

| Option | What it means |
|---|---|
| **A. Keep #112 open as the source for P9a (recommended)** | Do nothing with it now. P9a copies the parts in section 5 onto a fresh branch from a green `main`, after P1. |
| B. Rebase #112 onto `main` now | It needs the 2 conflicts resolved and `main` made green first, and it still makes OpenMausBot the default screen. |
| C. Close #112 | P9a would re-create the same ~1,100 lines. |
