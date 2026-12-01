# Promote rule (ClaimTrace)
No change reaches claimtrace.nahalabs.co.za unless the locked tests (docs/LOCKED.json, locked + also_locked) all pass on the exact build.

1. Start from a fresh server (a stateful test, "dual sign-off is shared", fails if an earlier run already signed the ledger).
2. `CT_URL=<build under test> EXPECT_COMMIT=<8-char commit> npm run gate:promote` writes /tmp/claimtrace-gate-proof.json and exits non-zero on any missing, skipped, renamed or failing locked test.
3. Tag the live commit first: `git tag rollback-$(date +%Y%m%d-%H%M) <live-commit> && git push origin --tags`.
4. Promote, then confirm the footer "Build <commit>" on the live site.
5. Rollback: redeploy the rollback tag.
