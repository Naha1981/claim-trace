# CI workflow handoff

`claimtrace-ci.yml` is the tested release-gate configuration intended for `.github/workflows/ci.yml`. It is stored here as a **proposal, not an active workflow** because GitHub rejected the app's push with:

> refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission

A repository owner can review and apply it through GitHub's own editor or reconnect the GitHub App in Arena with the required permission. Do not put a personal token in the repository or chat. Once applied, inspect the run for this exact branch/revision; local passing checks are not a substitute for a hosted run.

The proposed workflow uses Node 24.13.0, TypeScript, ESLint, `npm audit`, the existing test suite, the production build, 46 Linux Chromium browser checks and a disposable PostgreSQL 17 service test. Browser tests use only synthetic input; the PostgreSQL password in the workflow is a disposable CI fixture, not a production secret.
