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

**CT-SEC-01. Medium. Fixed on this branch (commit `0443ac4c`).** A public sample-tenant token overrode a signed-in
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

**Secrets in full history (CI run on GitHub, all 73 branches, every commit):**
- **gitleaks 8.30.1** reported 41 candidates (37 on the first run, 4 more on the next) and
  **trufflehog 3.100.1** reported 25. Each was opened
  and checked. **None is a live secret:**
  - **The public Firebase web key**, in `firebase-applet-config.json` and in 14 compiled site bundles
    on preview branches (`assets/`, `dist/assets/`). All 14 bundles were checked and hold only that
    same value.
  - **Checksum lists** (`docs/research/sa-insurance-research-verification.json`,
    `docs/delivery/sdk-history/`, `osint-worker/spiderfoot-manifest.json`) and one line of prose
    (`docs/delivery/CANONICAL_DATA_MODEL.md:75`).
  - **Made-up values in tests and examples:** `Synthetic-pass-1` passwords; a fake bank-account
    token (`tok_family_024`); a browser storage slot name (`SKILLS_KEY`); placeholder database
    addresses on `example.invalid`, `USER:PE…@HOST` and `u:p@`; deliberately hostile
    `user:pass@` addresses that tests check are refused; a fake Slack address
    (`T00000000/B00000000/invalid…`); and a connected-account ID returned by a test stub.
  - **Word matches:** the "Privacy Assurance" bot description (`server/assistant/backend.ts:109`)
    and an embedded sample picture.
- A local pattern scan over the same 660 commits agreed. It also found private-key headers only in
  a third-party README (`node_modules/dotenv`, briefly committed on a preview branch) and in the
  fake key at `server/postgresTransport.test.ts:71`.
- Every reviewed history result is listed by exact location: `.gitleaksignore` (commit, file, rule,
  line) and `security/trufflehog-baseline.txt`. Anything new still fails.

**Dependencies (trivy 0.76.2 and osv-scanner 2.7.1, CI run):**
- **`bun.lock` was stale.** It still carried the original template's name and older versions:
  cross-spawn 7.0.6, websocket-driver 0.8.1 and @grpc/grpc-js 1.9.16, all with HIGH or CRITICAL
  advisories. No current build uses it (Render runs `npm ci` from `package-lock.json`), but a Railway
  deploy used it on 28 Nov. It is now regenerated from `package-lock.json` with Bun 1.4.5, so it
  holds the same versions npm installs (cross-spawn 7.1.2, websocket-driver 0.8.3, grpc-js 1.14.7),
  and `bun install --frozen-lockfile` accepts it.
- **unzipper 0.10.14** (`CVE-2026-59972`) is the advisory already reviewed as `GHSA-2756-j7rr-9464`.
  exceljs only uses it for streaming reads; we load workbooks in memory. The CVE ID is now recorded
  as an alias, so all three scanners honour the one review.
- **uuid 8.3.2** (`GHSA-w5hq-g745-h8pq`, `CVE-2026-41907`): GitHub rates it medium; osv-scanner
  scores it 7.5. The flaw is in `v3()`, `v5()` and `v6()` when the caller supplies a buffer. exceljs
  only calls `v4()` with no buffer (`cf-rule-ext-xform.js` lines 1, 43, 77), and our code never
  imports uuid. Recorded as a reviewed exception until 11 Mar 2027.

**Cloud blueprint (trivy, config check):**
- `docs/ops/terraform/main.tf` is marked "REFERENCE ONLY. DO NOT APPLY." and nothing deploys it.
  trivy still found three HIGH gaps in it: Kubernetes secrets, Kafka data at rest and the evidence
  bucket had no customer-managed key (AWS-0039, AWS-0179, AWS-0132). The blueprint now defines one
  rotated KMS key and uses it for all three, so nobody copies an insecure layout later.

**Website semgrep (main `3840452`): 592 results.**
- 544 are style rules.
- 48 security candidates, 0 kept. `api/s.ts:38-52` escapes every value (lines 5-7), and the slug
  must match a strict pattern (line 19). `api/audit.ts:15,20` builds patterns from code literals.
  The `innerHTML` and missing-integrity notes in static pages are hardening items with no
  demonstrated exploit.

## Owner checks (not findings: the code gives no evidence either way)

- **Firebase web key** (`firebase-applet-config.json:4`, project `flavourly-27292`). It is meant to
  be public, but the Firestore rules and the key's API restrictions decide what it can do.
  trufflehog classes the value as a Gemini-format Google key: if the project has the Gemini
  (Generative Language) API switched on and the key is unrestricted, anyone could run AI calls
  billed to that project. We did not test the key against Google, because that would send it out.
  - **Owner action (5 minutes, Google Cloud console → APIs & Services → Credentials):** limit the key
    to the Firebase APIs it needs and to the site's web addresses.
  - **Also check:** that the Firestore rules refuse unsigned reads.

## The gate on every pull request from now on

`.github/workflows/security.yml` keeps CodeQL and the new-commit gitleaks scan, and adds:

| Job | What it runs | Blocks when |
|---|---|---|
| Secrets in full history | gitleaks 8.30.1 over every commit on every branch; trufflehog 3.100.1 with verification off | any candidate not in the reviewed lists (`.gitleaks.toml`, `.gitleaksignore`, `security/trufflehog-baseline.txt`) |
| Code scan | semgrep 1.187.0, rules at `a5ad1714`, metrics off, no login | a pull request adds a new ERROR or WARNING result |
| Dependencies and config | trivy 0.76.2 (packages, config, secrets) and osv-scanner 2.7.1 | HIGH/CRITICAL or CVSS 7.0+, minus exceptions reviewed in `docs/delivery/dependency-audit.json` (the same list the npm audit gate uses) |
| Findings contract | cloudflare validator on both findings files | a finding names a file or line that does not exist |

Every downloaded tool is pinned to a release at least 14 days old and checked against its
published sha256 before it runs. The new jobs' GitHub actions are pinned to commit IDs. The 24
older workflow steps still use version tags; pinning them is proposed for Phase F.

gitleaks, trufflehog, trivy and osv-scanner run on the GitHub runner, because their downloads are
blocked from this workspace. semgrep, the history pattern scan, the validator and all the
reproductions ran here as well.
