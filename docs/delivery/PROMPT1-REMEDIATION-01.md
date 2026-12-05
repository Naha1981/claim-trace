# Prompt 1 remediation 01 — legacy workspace deep links

**Bounded fix: PASS. Overall Prompt 1 gate: BLOCKED.** This is a follow-up to [the original baseline](BASELINE.md), not a replacement of its historical evidence and not authorisation to start Prompt 2. Synthetic navigation only; no deployment or live insurer data.

## Reproduced defect and changes

The existing `noon-fixes.spec.ts` document-link test failed before editing application code: expected `/ai-agents#workforce-tools`, received `/ai-agents` (exit 1). The retired `/workforce` route scheduled `navigate('/ai-agents')` during rendering, discarding the tool fragment and query.

- `src/App.tsx`: resolve this legacy alias in an effect, replace its history entry, preserve URL query/fragment, and keep route state path-only. Remove the now-unreachable empty legacy render branch. Other legacy redirects are unchanged.
- `src/routes.ts`: small local-only alias resolver, including configured application subpath support; no query parameter is interpreted as a destination.
- `src/lib/engine/legacyWorkforceRoute.test.ts`: three tests covering fragments, query retention, subpath/local-destination constraints and non-alias routes.
- `tests/e2e/navigation-deep-links.spec.ts`: three checks for document bookmark/reload/Back, chat and typed-command bookmarks. The original document-link assertion remains unchanged.

No payment, claim, model-egress, authentication or release-policy logic changed. `server/releasePolicy.ts` SHA-256 remains `d835be6863ae9eeccca8959e5224075ec598d6c338277851f4fd4ce01c8322f2`; package lock remains `dd5f1b1017124dda2ab55b6007434b5108574ea60ad70b951ef7b2bacb745518`.

## Exact commands and evidence

All commands ran from the repository root with the existing diagnostic dependency installation described in the original baseline. This does **not** resolve its native-install blocker. Logs are ephemeral `/tmp/ct-links-*.log`; results below are the durable record.

### Red and green browser checks

Red, before code edits (exit **1**, one failure):

```sh
DISABLE_HMR=true LD_LIBRARY_PATH=/tmp/ct-browser-libs/lib CT_CHROME=/tmp/chromium NAHASHIELD_DATA_DIR=/home/user/claim-trace/.data/remediation-links-red CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm exec --yes --package=node-linux-x64@24.13.0 -- npx playwright test tests/e2e/noon-fixes.spec.ts --workers=1 --grep 'voice "open documents"'
```

Green (exit **0**, **4 passed**, no skips):

```sh
DISABLE_HMR=true LD_LIBRARY_PATH=/tmp/ct-browser-libs/lib CT_CHROME=/tmp/chromium NAHASHIELD_DATA_DIR=/home/user/claim-trace/.data/remediation-links-green CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm exec --yes --package=node-linux-x64@24.13.0 -- npx playwright test tests/e2e/navigation-deep-links.spec.ts tests/e2e/noon-fixes.spec.ts --workers=1 --grep 'legacy|voice "open documents"'
```

Broader navigation/voice regression (exit **1**, **11 passed, 1 failed, 1 skipped**, 13 selected tests):

```sh
DISABLE_HMR=true LD_LIBRARY_PATH=/tmp/ct-browser-libs/lib CT_CHROME=/tmp/chromium NAHASHIELD_DATA_DIR=/home/user/claim-trace/.data/remediation-links-regression CLAIMTRACE_DATA_MODE=synthetic CLAIMTRACE_MODEL_MODE=rules_only npm exec --yes --package=node-linux-x64@24.13.0 -- npx playwright test tests/e2e/navigation-deep-links.spec.ts tests/e2e/noon-fixes.spec.ts tests/e2e/voice-mic.spec.ts --workers=1 --grep 'legacy|voice|workforce'
```

All three new tests, original document-link test and top-bar typed document command pass. The additional failure is `voice-mic.spec.ts:31`, "every menu page opens by its spoken name": its preliminary button-count assertion expects at least 43 but finds 38. It fails before testing menu destinations. Do not lower the count to hide a possible missing-route regression; reconcile the current registry, navigation and voice coverage separately. This check was not isolated against the unmodified baseline in this follow-up, so its pre-existing status is **not proven** here. The skipped check requires a fake microphone and real Vosk model; it is not a pass.

### Unit, static, build and software acceptance

| Exact command | Exit | Result |
|---|---:|---|
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npx tsx --test src/lib/engine/legacyWorkforceRoute.test.ts` | 0 | 3 passed |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm test` | 0 | 600 total; 599 passed, 0 failed, 1 skipped |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint` (first run) | 2 | TypeScript identified the now-unreachable empty `/workforce` branch after the early return; removed that no-op branch |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint` (rerun) | 0 | Typecheck passes |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run lint:eslint` | 0 | 0 errors, 37 warnings; warnings are not represented as clean output |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run build` | 0 | Build passes; existing large-chunk/mixed-import warnings remain |
| `npm exec --yes --package=node-linux-x64@24.13.0 -- npm run test:acceptance` | 0 | 38 passed, 6/6 software invariants; not insurer or Finance signoff |

Build and the full unit suite were rerun after the unreachable no-op JSX line was removed, with the same successful exits/counts. Final typecheck, ESLint, acceptance and broader browser regression also ran after that deletion. Generated tracked acceptance/browser report churn was restored; no test assertion or fixture was changed to manufacture a green result.

## Decision-record context

Read-only Notion pagination continued on decision page `42c0c662fcb0811883a6de65fec3aaea`. Visible A10–A13 entries record historical media limitations, graph preview and merge claims, incomplete touch verification and pre-existing E2E claims, plus a later Fabric preview pending separate approval. These are **recorded claims**, not this agent's independent production verification or authority to deploy, merge, delete infrastructure, or import data. The initial large response was truncated; the entire page has **not** been read. No Notion content was modified. Current continuation cursor after the smaller pages is `42d0c662-fcb0-81e5-ae75-f36572f828df`.

## Remaining risks, manual review and rollback

- Original baseline blockers remain except the isolated document-link defect: native clean installation/media runtime, remaining browser failures, full unbounded E2E/promotion evidence, provenance gaps and production-boundary reconciliation. New menu-count failure above remains unresolved. No claim of overall browser readiness.
- Browser tests establish canonical root-path behavior. Configured deployment subpaths have unit coverage only, not a deployed browser check.
- Manual review still required: independently check document/chat/command bookmarks on desktop/mobile; confirm Back returns to the referring screen. No human signoff is claimed.
- No public-domain, infrastructure, secrets, account or customer-data action. No live processing permission is inferred from Notion history.
- Rollback: revert this bounded remediation commit on the active branch after review (application files and its two new test files). No database migration or infrastructure rollback is needed. Do not revert or rewrite the original baseline evidence.

**Stop here for review. Prompt 2 is not started; Prompt 1 remains BLOCKED.**
