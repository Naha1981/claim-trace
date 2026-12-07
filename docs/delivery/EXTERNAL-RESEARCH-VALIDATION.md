# External Research — Implementation Validation Report

Date: 2026-11-29. Branch `arena/d4ca1e25-claim-trace`, built on HEAD `7a930733e3fb91cf6f550b06754db262b9d88313`.
Runtime used for checks: Node 24.13.0, Chromium at `/tmp/chromium` (sandbox build only).

**Bottom line:** the code is built and tested inside the sandbox. It has **not** been deployed to a host outside Arena,
and **no real South African judgment has been retrieved yet.** Acceptance tests 2 and 3, and the live versions of 4–6,
can only be passed by running `external-research/verify-deployment.mjs` on an approved outside host (see the deployment review).

## Results of the final run

| Check | Result | Log |
|---|---|---|
| TypeScript (`tsc --noEmit`, stack 8000) | PASS (the first full run found 2 type errors in a test helper's DNS-lookup typing; fixed with JSDoc in `retrieve.mjs`, then rerun PASS) | `.cache/research-types.log` |
| ESLint | 0 errors, 43 warnings (same warnings as before this work) | `.cache/research-eslint.log` |
| Full unit suite | 1833 tests: 1832 pass, 0 fail, 1 skip (the skip was already there) | `.cache/research-unit.log` |
| Component tests | 259/259 pass | `.cache/research-components.log` |
| Research API + Desk + research CI gates (after final edit) | 37/37 pass | `.cache/research-focused.log` |
| All 27 CI gate files (after manifest refresh) | 403/403 pass | `.cache/research-gates-final.log` |
| Licence gate | clean, 724 production packages | `.cache/research-licenses.log` |
| Provenance completeness | PASS, 34 open review items (not legal clearance) | `.cache/research-provenance.log` |
| Wording gate | clean | `.cache/research-wording.log` |
| Vite production build | PASS | `.cache/research-build.log` |
| Real browser test of the new screen (production build + REST fixture with synthetic documents) | 1/1 pass at 390px and 1440px | `.cache/research-ui.log` |
| Existing Forensic Desk browser tests (regression) | 2/2 pass | `.cache/research-desk-browser.log` |
| Actual Chrome DevTools MCP 1.14.0 + CDP on a synthetic static document | PASS; page scripts executed: false; private-network hits: 0 | `.cache/research-mcp-browser.json` |
| Shipment readiness snapshot | exit 2 = BLOCKED (expected; never a release approval) | `docs/delivery/shipment-readiness.json` |

## The nine acceptance tests

| # | Test | Status |
|---|---|---|
| 1 | ClaimTrace requests research through its API | Shown locally: gateway → secured REST → async job (API tests + browser test) |
| 2 | Service reaches permitted public sites without Arena | **NOT DEMONSTRATED**: no outside host yet |
| 3 | Real SA court judgment retrieved | **NOT DEMONSTRATED** |
| 4 | Original URL + SHA-256 recorded | Implemented and tested on synthetic bytes; live proof pending test 3 |
| 5 | Extracted facts linked to exact source passages | Implemented with exact text offsets; live proof pending |
| 6 | Duplicates detected | Implemented and tested (same bytes from two publishers keep separate provenance) |
| 7 | Results visible in ClaimTrace | Shown in the real browser test (`/external-research`) |
| 8 | Primary vs secondary clearly separated | Shown; news never becomes a court finding; all imports start UNVERIFIED |
| 9 | Honest failure reporting | Tested: blocked robots, timeouts, private DNS, missing dates (null) and outages all report errors, nothing invented |

## Source file hashes (SHA-256) at validation time

```
4358494b3f1a01c74eca7cb77ed85b86789ba8c73fc19d52cda4227640b04e47 external-research/browser.mjs
1e20781b02d5d1e21b1df5d25a90b93163b9d823634b2384ea50935a033e5333 external-research/extract.mjs
e17610920686b67a85e9bca078501070f9259881199d15be2aae9149f0458d93 external-research/http.mjs
b26bc48bbbf4a4bc20389a1f5a87fdf372bbf934453f325d66adf78bd0ab2e07 external-research/jobs.mjs
0c538f8879d810a12895ad716df216dc7da1bed42df197744a930100c99ee7a0 external-research/main.mjs
e6ca9f9735d148534c82539e9199806f79350e384e94807c8bf550d7bd7dd7c5 external-research/pdf-worker.mjs
9b85d04414567b89c5b572d69bd361cde7aef90f1edbd89403c047bf045aefb3 external-research/retrieve.mjs
5f9f1b25a10ef35b7afe0ec2e43301b995833eb0f60c8bfbb834d431f6aac525 external-research/sources.mjs
21ff292f73032f1c5aa8a5cd63b8ea7ecc798922722a8b649ea7664c061b5a03 external-research/verify-deployment.mjs
86b04fcc8cc3de60afc1518597b92ef6288e1913c350d5f35159d538aac94a75 server/externalResearch.ts
c6d13179f35f1f896ee5b0f3ef6e5d4337dcacd935cc8724546b9884ab95061f src/components/ExternalResearchView.tsx
dcc773ced48ffbd7369c1bd871f30aa4af94dd7f02f54b0c6a615a24ec516a6e external-research/package-lock.json
9a9f219bd9adee36a839cda295bc635a07fc96ca577e1d027f119b34106bcfde external-research/source-policy.example.json
```

## What the live run needs (summary; details in EXTERNAL-RESEARCH-DEPLOYMENT-REVIEW.md)

1. A host outside Arena that you already have or approve (a small Linux VM/VPS with about 2 vCPU and 4 GB RAM is enough; no paid service is set up without your approval).
2. Node 24, Chromium, the service template `external-research/deploy/claimtrace-research.service.example`, a private token, and an outbound HTTPS rule limited to the approved source hosts.
3. Turn on a source in the policy file only after its terms and robots.txt have been reviewed (all 13 start off).
4. Run `RESEARCH_VERIFY_CASE_REFERENCE=<a known public SAFLII case number> node external-research/verify-deployment.mjs` on that host.
   Passing it proves tests 2–6 for that one document. It does not prove legal authority or the host's physical location.

## Update — small/free-host profile (2026-11-29, second run)

Changed only the research service, its screen messages, and its docs/tests. Other ClaimTrace behaviour is unchanged
(full unit, component and Desk browser suites re-run).

| Check | Result |
|---|---|
| TypeScript | PASS |
| ESLint | 0 errors, 43 warnings (same warnings as before) |
| Full unit suite | 1840 tests: 1839 pass, 0 fail, 1 skip (the same skip as before; 7 new small-host tests) |
| Component tests | 259/259 |
| Research API + small-host + Desk + research CI gates | 44/44 (`.cache/research-smallhost.log`) |
| All 27 CI gate files | 403/403 |
| Licences / provenance / wording | clean / PASS (34 open review items) / clean |
| Production build | PASS |
| New screen browser test / existing Desk browser tests | 1/1 / 2/2 |
| Real MCP 1.14.0 + CDP synthetic document, standard and small profiles | PASS both; peak about 296 MB / 290 MB PSS for the whole process tree |
| Idle service, small profile, SAFLII-only policy | starts; health reports `runtime_profile: small`, `jobs_run_one_at_a_time: true`; about 36 MB PSS |

Bug found and fixed during this run: `/v1/sources` reported every source with a policy entry as `enabled`, even when it was
switched off. It now uses the same check the retriever enforces, and a test confirms that only `saflii` shows as enabled.

Still **not demonstrated**: retrieval from outside Arena and a real SAFLII judgment. Use `docs/delivery/EXTERNAL-RESEARCH-FREE-HOST.md`
(Option A, the free GitHub runner) to produce that evidence.
