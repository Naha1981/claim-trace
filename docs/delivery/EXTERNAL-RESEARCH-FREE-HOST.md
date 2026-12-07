# Running the research service on a free or small host

Written for the owner, who has no budget for servers. Nothing here costs money or needs a card.
Nothing has been deployed yet, and **no real SAFLII judgment has been retrieved yet.**

## What changed for small hosts (research service only; the rest of ClaimTrace is unchanged)

| Setting | Before (standard) | Small profile (`RESEARCH_PROFILE=small`) |
|---|---|---|
| Jobs running at the same time | 1 | 1 (unchanged, now tested) |
| Jobs allowed to wait in line | 200 | 10. More gets a clear "busy, try later" message (`SERVICE_QUEUE_FULL_RETRY_LATER`) |
| Parallel API calls per investigator scope | 4 | 2 |
| Time allowed per job | 60 s | 90 s (slow shared CPUs) |
| PDF reader memory | 384 MB | 128 MB |
| MCP helper memory | default | 96 MB |
| Node service memory | default | 192 MB (`--max-old-space-size=192`) |
| Chromium | normal headless | low-memory switches (no GPU, 1 renderer, small caches, no images, small JS heap) |

The Chromium sandbox, robots.txt checks, DNS pinning, script blocking and the "never bypass" rules are **the same in both
profiles**. The browser refuses any Chromium switch that is not on the reviewed low-memory list. That includes `--no-sandbox` and proxies.

**Measured in the sandbox** (Node + Chrome DevTools MCP + Chromium, one document):
- The service waiting with no job running uses about **36 MB**.
- Peak during a job is about **290 MB** for a small page and about **350 MB** for a 1 MB judgment page.

The low-memory switches made little difference on these one-page tests. Most of the saving comes from running one job at a time
and starting Chromium only while a job runs. So a host with **1 GB of RAM** is comfortable, and **512 MB** is tight but possible.
These numbers are approximate and are not a host acceptance test.

## Sources
- `external-research/source-policy.saflii-only.json`: **SAFLII is the only source switched on**, on the owner's instruction
  (dated 2026-11-29, expires 2027-02-27). Originals are kept for hash checks. Court judgments are official legal texts (Copyright Act s12(8)(a)).
  Re-check SAFLII's terms before the expiry date.
- `external-research/source-policy.example.json` stays all-off.

## Bot checks and login walls (honest failure, never bypassed)
- Cloudflare challenges, reCAPTCHA, hCaptcha, Turnstile, Imperva/Incapsula, DataDome, PerimeterX, DDoS-Guard and Sucuri pages
  (detected from response headers or page text) produce `BOT_CHECK_DETECTED_NO_BYPASS`. That includes a bot check on robots.txt.
- Login and subscription walls produce `LOGIN_OR_PAYWALL_NO_BYPASS`.
- The service stops at once. It doesn't retry, solve or work around the check, and it records no evidence. ClaimTrace shows a plain-English explanation on the job.

## Option A — free, no card, no server: GitHub Actions (recommended first step)
The ClaimTrace repository is public, so GitHub-hosted runners are free. Workflow: `.github/workflows/external-research-verify.yml`.
It runs only when you press the button. The run happens on GitHub's network, outside Arena, and uses:
- the small profile
- a **512 MB memory cap and 1 CPU**, to imitate a small host
- the SAFLII-only policy
- the verify script.

It records the peak memory and publishes the result as a downloadable file.

Steps:
1. The workflow must be on the `main` branch before GitHub shows the button, so PR #55 has to be merged first.
2. On GitHub, open **Actions → "External research - real SAFLII check" → Run workflow**.
3. *Optional:* choose mode **find** to list SAFLII judgment links. If SAFLII's robots.txt blocks its search page,
   this fails honestly. In that case, find a judgment yourself on saflii.org.
4. Choose mode **verify**. Paste a judgment URL (`https://www.saflii.org/za/cases/...`) and the case number exactly as printed in the judgment.
5. A pass shows the real URL, the SHA-256 hash, that the case number was found in the text, and that the duplicate was detected.
   That is the real evidence for acceptance tests 2–6. A failure shows the exact reason, for example `ROBOTS_DISALLOWED` or `BOT_CHECK_DETECTED_NO_BYPASS`.

Limits:
- GitHub Actions is for checks and tests, not a 24/7 server. Use it to prove retrieval works, not to run ClaimTrace's daily research.
- **Never put claimant or deceased information into this workflow.** It is for public judgments only.

## Option B — any small Linux machine you already have (a spare PC or laptop, or a free VM if you get one)
- Use `external-research/deploy/claimtrace-research-small.service.example`: 512 MB cap, 1 CPU, SAFLII-only, small profile.
  You can also run `npm --prefix external-research run start:small` after setting the required variables.
- The machine needs Node 24, Chromium, outbound HTTPS, and a way for ClaimTrace to reach it over HTTPS.
- Container-only free platforms often block Chromium's sandbox. The service then refuses to start a browser
  (`CHROMIUM_EXITED`) rather than running without the sandbox. That is deliberate.

Once any host is up, run the verify script from the deployment review against it with a real SAFLII case number.
