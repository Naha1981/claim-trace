# Security gate, 13 December 2026

**Scope:** our own repositories only: `Naha1981/claim-trace` (full history, all 73 branches, 660
commits) and the three reported website items in `Naha1981/nahalabs-website`.
**Method:** cdmx-in/security-review (commit `a8a5380`): a local engine of semgrep, gitleaks,
trufflehog, trivy and osv-scanner, keeping only findings traced to a real file and line. The
findings contract is cloudflare/security-audit-skill (commit `0af7d42`): `findings.json` must
pass its validator, which rejects any finding whose file or line does not exist. Free tools only,
no accounts, nothing paid, and no candidate secret sent to any vendor (trufflehog runs with
verification off).
**Rule applied:** a finding without file, line and evidence is left out. No exceptions.

Machine-checked findings: [`findings.json`](findings.json) (ClaimTrace, checked against this
checkout) and [`nahalabs-website.findings.json`](nahalabs-website.findings.json) (checked against
the website code just before its fix, commit `510f297`). CI runs the validator on both.

## Verdicts on the three reported items

| # | Claim | Verdict | Evidence |
|---|---|---|---|
| a | `server.ts` visitor bypass ignores `CLAIMTRACE_DATA_MODE`, so an insurer-mode host serves the claim book to anonymous requests | **Refuted** (the fact is true, the consequence is not) | `server.ts:333`: `visitorOpen` has no data-mode check. But `server.ts:201` runs `assertEvaluationRelease()` before any `/api` route, and `server/releasePolicy.ts:7` throws `LIVE_DATA_RELEASE_BLOCKED` for every mode but synthetic. Booting with `CLAIMTRACE_DATA_MODE=insurer` exits 1. Second layer: `server/workspaceIsolation.ts:63-64` gives an anonymous request a new random visitor workspace; forged cookies are refused. Test: `tests/ci-gates/security-finding-visitor-bypass.spec.ts` (3 tests; a planted cookie weakness made it fail). Hardening advice: tie `visitorOpen` to `syntheticHost` like `visitorSample` (`server.ts:340`). |
| b | Website admin session accepts an empty password as signing key | **Confirmed in history, already fixed** on website `main` by `a6938e8` | Before: `api/content-upload.ts:15` and `api/content-records.ts:13` used `HMAC(CONTENT_ADMIN_PASSWORD \|\| "")`. A cookie forged with an empty key got past the 401 check (`content-records.ts:31`) and reached the 500 at line 34. After: `if (!secret) return false` (`content-upload.ts:7-8`, `content-records.ts:8-9`). Login itself always refused an empty password (`content-auth.ts:10`). |
| c | Store order endpoint takes the amount from the request body | **Confirmed in history, already fixed** on website `main` by `a6938e8` | Before: `api/enquiries.ts:49` read `Number(raw.amount)`; the owner's email said to charge it (lines 92, 99). `tests/store-order-price.test.ts` on the pre-fix code: a tampered amount was stored as 1 (expected 99); a product not on sale returned 200 (expected 400). After: price from `api/_store-prices.ts`; 6 of 6 pass. |

## New finding from the gate

**CT-SEC-01. Medium. Fixed in this commit.** A public sample-tenant token overrode a signed-in
account's role.

- **Where:** `server.ts` `getActorContext`. Before the fix it read the `x-sample-tenant-token`
  header (old line 155) before the verified account token (old line 161).
- **Why it matters:** the Tenant Lab password and authenticator secret are published on purpose
  (`src/lib/engine/tenantAccess.ts:13`). Anyone could mint that token.
- **Evidence:** run on 13 Dec against the real server, with sign-in on and made-up data only.
  1. A signed-in **Finance** account asked for the Forensics co-signature on ledger entry
     SYN-001 and was refused (403).
  2. The same account added a Tenant Lab token and was let through (200).
  3. It then also gave the Finance co-signature (200).
  So one person signed both halves of the two-person check, and the audit row named the fictional
  sample user instead of the real account.
- **Reach:** limited to synthetic data today, because an insurer-data host cannot start
  (`server.ts:201`).
- **Fix:** the verified account token is now checked first. The sample-tenant actor applies only
  when no account token is present, the same rule `server/sourceInvestigationHttp.ts:28` already
  had.
- **Test:** `server/sampleTenantRoleOverride.test.ts` starts the actual server and repeats the
  attack. It fails on the old code (200 instead of 403) and passes on the new code. The Tenant Lab
  browser tests still pass (41 passed, 1 skipped).

## Scanner results and what was discarded

**semgrep 1.187.0, community rules at `a5ad1714`, run locally on 1,192 tracked files: 4,439 results.**

- **3,744 are style rules,** not security. 3,443 flag on-screen text that is not translated,
  227 are template-string hints, and 74 are other string-helper notes.
- **591 are generic-API-key matches** in `docs/delivery/*.json`. These are SHA-256 file
  checksums, not keys.
- **104 security candidates were opened and checked, 0 kept.** They were discarded for these
  reasons:
  - **Input already checked or escaped:**
    - `server.ts:1078` (a display label, not SQL);
    - `server.ts:1517` (allow-listed module, React escapes it);
    - `externalResearch.ts:426` (ID pattern-checked at line 392);
    - `src/lib/reports/frontPage.ts` and `AiGovernanceView.tsx` (every value goes through `esc()`).
  - **Prototype-key worries ruled out:**
    - The `bots.ts` actions were tried with `__proto__`, `constructor`, `prototype` and
      `hasOwnProperty`. All were refused and nothing was polluted.
    - `osint-worker/jobs.mjs:51` is guarded by `Object.hasOwn` at `validate.mjs:99`.
    - `countUsage` only receives known bot IDs (`service.ts:154`).
    - `plainIndicator` only receives engine reason codes.
    - `insurerIntake.ts:346` serves a fictional mock feed.
  - **Fixed-size or fixed-source values:**
    - `forensicStore.ts:34` (the tag is always 16 bytes);
    - pattern-building code where every pattern comes from a code literal (`researchFallback.ts:57`,
      `docForensics.ts:44`, `regulatoryFeed.ts:306`, `syntheticExtractPreflight.ts:50`, the
      workforce engines).
  - **Test files or local tools:**
    - `*.test.ts` deliberately feed in hostile `<script>` text;
    - `portal-runner/`, `scripts/`, `staging-synthetic/` and `docs/` pages are not served by the
      product.
  - **Public by design** (see the next section): the Firebase web key and the Tenant Lab
    authenticator secret.
  - **24 GitHub Actions use version tags, not commit IDs.** This is a supply-chain hardening
    note, not a vulnerability. Proposed for Phase F.

**Secrets in full history:**
- A local pattern scan covered all 660 commits on 73 branches (cloud, GitHub, payment, Slack,
  AI-provider and Notion token formats, private keys, database URLs). It found no live secret.
- The hits were explained as follows:
  - The Firebase web key, 15 times.
  - Private-key headers in a third-party README (`node_modules/dotenv`, committed once on a static
    preview branch and removed in `a7b14f68`), and the fake key in `server/postgresTransport.test.ts:71`.
  - Database URLs, all `localhost` examples with no password.
- gitleaks and trufflehog repeat this in CI. Their downloads are blocked from this workspace,
  which is also why trivy and osv-scanner run in CI only.

**Website semgrep (main `3840452`): 592 results.**
- 544 are style rules.
- 48 security candidates, 0 kept. `api/s.ts:38-52` escapes every value (lines 5-7), and the slug
  must match a strict pattern (line 19). `api/audit.ts:15,20` builds patterns from code literals.
  The `innerHTML` and missing-integrity notes in static pages are hardening items with no
  demonstrated exploit.

## Owner checks (not findings: the code gives no evidence either way)

- **Firebase web key** (`firebase-applet-config.json:4`, project `flavourly-27292`). It is meant to
  be public, but the Firestore rules and the key's API restrictions decide what it can do. Those
  can only be checked in the Firebase console.

## The gate on every pull request from now on

`.github/workflows/security.yml` keeps CodeQL and the new-commit gitleaks scan, and adds:

| Job | What it runs | Blocks when |
|---|---|---|
| Secrets in full history | gitleaks 8.30.1 over every commit on every branch; trufflehog 3.100.1 with verification off | any candidate (three narrow, documented exclusions in `.gitleaks.toml`) |
| Code scan | semgrep 1.187.0, rules at `a5ad1714`, metrics off, no login | a pull request adds a new ERROR or WARNING result |
| Dependencies and config | trivy 0.76.2 (packages, config, secrets) and osv-scanner 2.7.1 | HIGH/CRITICAL or CVSS 7.0+, minus exceptions reviewed in `docs/delivery/dependency-audit.json` (the same list the npm audit gate uses) |
| Findings contract | cloudflare validator on both findings files | a finding names a file or line that does not exist |

Every downloaded tool is pinned to a release at least 14 days old and checked against its
published sha256 before it runs.
