# Protecting `main`

Insurers use the app built from `main`. This rule set stops anyone, including
the owner and automated agents, from:

- pushing straight to `main` (every change goes through a pull request);
- merging when the tests, the PostgreSQL tests, the secret scan or CodeQL fail;
- force-pushing over `main` or deleting it.

No reviewer approval is required, because there is one owner. Add one later
when a second engineer joins.

## Switch it on (owner only, about two minutes)

The agent's GitHub connection cannot change repository settings, so the owner
does this once:

1. Open the repository on GitHub, then **Settings → Rules → Rulesets**.
2. Click **New ruleset → Import a ruleset**.
3. Choose `docs/ops/github-main-ruleset.json` from this repository (download
   it first).
4. Check that the name reads **Protect main** and enforcement reads
   **Active**, then click **Create**.

To check it works: open any pull request whose checks are still running. The
merge button stays disabled until they pass.

If a check is renamed in `.github/workflows`, update the rule set too, or
merges will wait for a check that never arrives.
