# Social Analyzer in ClaimTrace: licence boundary (AGPL-3.0)

**Owner decision (2026-12-07):** use Social Analyzer despite its AGPL-3.0
licence. This reverses the earlier "skip Social Analyzer" decision.

## What is AGPL here and what is not

| Part | Licence | Why |
| --- | --- | --- |
| `social_analyzer-0.45` wheel (upstream, unmodified) | AGPL-3.0 | upstream licence; see `../notices/social-analyzer-LICENSE` |
| `osint-worker/social-analyzer/run.py` | AGPL-3.0-only | it imports and runs Social Analyzer in the same Python process |
| Rest of ClaimTrace (Node gateway, worker job service, UI) | ClaimTrace's own licence | it never imports Social Analyzer. It starts `run.py` as a separate program and exchanges JSON over stdin/stdout only |

Keeping Social Analyzer in its own process with a plain JSON interface is the
usual way to keep a copyleft program separate from the rest of a system. This
is an engineering position, **not legal advice**. Have counsel confirm it
before commercial distribution.

## Obligations the operator must keep

1. **Source offer (AGPL section 13).** Investigators use the worker over a
   network, through ClaimTrace. Anyone who can use it must be able to get the
   exact source of `run.py` and of Social Analyzer 0.45:
   - `run.py` is in this repository.
   - Social Analyzer is the unmodified wheel `social_analyzer-0.45-py3-none-any.whl`
     (sha256 `3f47114ceb1e5c4adeddf4dff67c50e9a96dbd379b403caad2608e6b24ff7a7b`,
     from https://pypi.org/project/social-analyzer/0.45/ and https://github.com/qeeqbox/social-analyzer).

   The worker's `/v1/health` reports the version. If this repository is made
   private, publish `run.py` some other way.
2. **Keep the licence texts** in `osint-worker/notices/` with any copy of the worker.
3. **Changes to `run.py` stay AGPL-3.0-only** and must be published in the same way.

## Upstream files are not modified

`run.py` checks the sha256 of the installed upstream `__main__.py`
(`5a04fc302fa1b2a4f4c7cc108244282104eb5bfa9a4a5166411486425dead4ec`) and
refuses to run if it has changed. Restrictions are applied at run time, not
by editing upstream code:

- HTTPS only, with certificate verification forced on (upstream sends `verify=False`).
- No proxies from the environment.
- `galeodes` (screenshots/Selenium) and `langdetect` are not installed; inert stubs replace them.
- Metadata, extraction, screenshots and logs are off.
- Only the reviewed site list built by `social-analyzer-policy.mjs` is used.
- Upstream never downloads a replacement list.
- Cloudflare/captcha pages are counted as "bot checks reported" and never bypassed.
