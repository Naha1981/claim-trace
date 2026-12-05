# Promote rule (ClaimTrace)

> **Delivery hold:** passing these tests is necessary but not sufficient for an
> insurer release. The current production repository/origin must first be
> reconciled; the supplied delivery programme and historical domain record
> disagree. Preserve `server/releasePolicy.ts`. Require insurer-specific data,
> security, privacy, Finance and operational acceptance and explicit owner
> approval of the exact commit and target. This record does not authorise a
> deployment, domain move or execution of the historical commands below.
> See [controlled-delivery baseline](delivery/BASELINE.md).

No change reaches claimtrace.nahalabs.co.za unless the locked tests (docs/LOCKED.json, locked + also_locked) all pass on the exact build.

1. Start from a fresh server (a stateful test, "dual sign-off is shared", fails if an earlier run already signed the ledger).
2. `CT_URL=<build under test> EXPECT_COMMIT=<8-char commit> npm run gate:promote` writes /tmp/claimtrace-gate-proof.json and exits non-zero on any missing, skipped, renamed or failing locked test.
3. Tag the live commit first: `git tag rollback-$(date +%Y%m%d-%H%M) <live-commit> && git push origin --tags`.
4. Promote, then confirm the footer "Build <commit>" on the live site.
5. Rollback: redeploy the rollback tag.
