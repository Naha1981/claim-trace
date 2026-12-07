# ClaimTrace OSINT worker: deployment guide

The OSINT worker runs three open-source tools on its own machine:

- **Maigret**: username → possible public profiles.
- **Social Analyzer**: username → possible public profiles.
- **SpiderFoot**: a few reviewed lookups on an e-mail, phone or username.

The main ClaimTrace app never runs these tools. It sends a job only after a
second person has approved the identifier (four-eyes). Approving one
identifier starts one job for each tool that supports its type:

| Identifier | Tools |
|---|---|
| username | Maigret, Social Analyzer, SpiderFoot (Keybase) |
| e-mail | SpiderFoot (Gravatar, Debounce) |
| phone | SpiderFoot (carrier, offline) |
| full name, alias | recorded for the investigator; **never searched automatically** |

**Status (2026-12-07):** all three tools are built and tested on synthetic
data. What has actually been run in the build sandbox:

- All three real tools against local fake HTTPS websites.
- A check that each one refuses an untrusted certificate.
- One live single-site check each for Maigret and Social Analyzer against
  GitHub's public mascot account (`octocat`).
- An offline phone-carrier lookup with SpiderFoot.

**No search of a real claimant or deceased person has been done, and no
deployed worker exists yet.**

## Where it may run

- **Only on a host the insurer has approved, outside Arena.** The Arena sandbox
  cannot reach public websites, and the sandbox is not an approved place to
  process personal identifiers.
- **Never on CI or on public GitHub runners.** `main.mjs` refuses to start when
  `CI` or `GITHUB_ACTIONS` is set. Usernames are personal information, and
  public runner logs are not a lawful place for them.
- A small free VM (1 vCPU, 1 GB RAM) is enough for `OSINT_PROFILE=small`.
  The worker runs one job at a time.

## Install (on the approved host)

1. Install Node 24 and **Python 3.11.5 or newer** (Debian 13 or Ubuntu 24.04
   are fine). The fixed `soupsieve` 4.x needs at least 3.11.5, and pip will
   refuse to install on an older Python.
2. Create a virtualenv with binary wheels only, using the reviewed lock file:
   `python3 -m venv /opt/claimtrace-osint/venv`
   `/opt/claimtrace-osint/venv/bin/pip install --only-binary=:all: -r osint-worker/requirements.lock.txt`
3. Find the bundled database:
   `/opt/claimtrace-osint/venv/lib/python3.*/site-packages/maigret/resources/data.json`.
   The worker checks its SHA-256. It refuses any database other than the
   reviewed 0.6.7 one
   (`99e70fe7167b1c884a221d41f8a1815e40ca1db7a07581b6b401fd590e5b6fa4`).
4. Create a long random key in a file that only the service user can read:
   `head -c 48 /dev/urandom | base64 > /etc/claimtrace-osint/token && chmod 600 /etc/claimtrace-osint/token`.

5. **Optional: SpiderFoot.**
   - Use a separate venv and the source tree of the exact reviewed commit:
     ```
     python3 -m venv /opt/claimtrace-osint/sf-venv
     /opt/claimtrace-osint/sf-venv/bin/pip install --only-binary=:all: --require-hashes -r osint-worker/spiderfoot-requirements.lock.txt
     curl -L -o /tmp/sf.tar.gz https://codeload.github.com/smicallef/spiderfoot/tar.gz/0f815a203afebf05c98b605dba5cf0475a0ee5fd
     tar -xzf /tmp/sf.tar.gz -C /opt/claimtrace-osint/
     ```
   - Do **not** run SpiderFoot's own `pip install -r requirements.txt`. It
     pins old, vulnerable `cryptography` and `pyOpenSSL`.
   - The worker checks the SHA-256 of all 29 SpiderFoot files it loads
     (`osint-worker/spiderfoot-manifest.json`). It refuses a changed tree.
6. **Optional: Social Analyzer (AGPL-3.0).**
   - Use a separate venv. `--no-deps` is required, so the screenshot and
     Selenium packages are never installed:
     ```
     python3 -m venv /opt/claimtrace-osint/sa-venv
     /opt/claimtrace-osint/sa-venv/bin/pip install --no-deps --only-binary=:all: --require-hashes -r osint-worker/social-analyzer-requirements.lock.txt
     ```
   - The site list is `/opt/claimtrace-osint/sa-venv/lib/python3.*/site-packages/social-analyzer/data/sites.json`.
     It is hash-checked.
   - Read `osint-worker/social-analyzer/NOTICE.md` (licence boundary and
     source offer) before switching it on.

## Environment variables

| Variable | Required | Meaning |
|---|---|---|
| `OSINT_DATA_DIR` | yes | Private directory for the encrypted job store and the reviewed site list |
| `OSINT_TOKEN_FILE` | yes | Service key file (mode 0600) |
| `OSINT_MAIGRET_BIN` | yes | Absolute path to the venv `maigret` binary |
| `OSINT_MAIGRET_DATA_JSON` | yes | Path to the bundled Maigret `data.json` (hash-checked) |
| `OSINT_EGRESS_APPROVAL_REF` | yes | Your written approval reference for outbound searching from this host |
| `OSINT_SPIDERFOOT_DIR` | no* | Absolute path to the extracted SpiderFoot `0f815a2…` source tree. Switches SpiderFoot on |
| `OSINT_SPIDERFOOT_PYTHON` | no* | Absolute path to `sf-venv/bin/python` |
| `OSINT_SA_PYTHON` | no* | Absolute path to `sa-venv/bin/python`. Switches Social Analyzer on |
| `OSINT_SA_SITES_JSON` | no* | Absolute path to Social Analyzer's bundled `sites.json` (hash-checked) |
| `OSINT_CA_BUNDLE` | no | Absolute path to a CA bundle for the Python tools (e.g. `/etc/ssl/certs/ca-certificates.crt`). Certificate checks are never switched off |
| `OSINT_PROFILE` | no | `small`: top 150 sites, 6 connections, queue of 10. Default: 300 sites, 12 connections, queue of 20 |
| `OSINT_PORT` | no | Default 3910. Put HTTPS (a reverse proxy) in front of it |

\* Set both variables of a pair to switch that tool on, or neither. If only
one is set, the worker refuses to start. A tool that is not switched on shows
as "tool not switched on at the OSINT worker" in ClaimTrace; nothing is
invented for it.

Start the worker with `node --import tsx osint-worker/main.mjs`, run from the repository root.

**Outbound hosts to approve** (`OSINT_EGRESS_APPROVAL_REF`):

- Maigret and Social Analyzer: the sites in their reviewed lists.
- SpiderFoot: `secure.gravatar.com`, `disposable.debounce.io` and `keybase.io`.
  The phone lookup is offline.

## Connecting ClaimTrace

On the ClaimTrace server, set:

- `CLAIMTRACE_OSINT_URL`: the HTTPS origin only, e.g. `https://osint.example.org/`.
  Plain HTTP, paths, query strings and credentials in the URL are refused.
- `CLAIMTRACE_OSINT_TOKEN_FILE`: the same key, in a 0600 file.

If these are not set, ClaimTrace Intelligence still works for death-notice
capture, review and dossiers. Approved searches are then recorded as
`NOT_SUBMITTED` and can be retried later.

## What the worker will and will not do

**All tools**

- HTTPS only, with certificate checks always on. Upstream Maigret and
  upstream Social Analyzer both switch certificate checks off. ClaimTrace
  turns them back on at run time (`maigret_runner.py`, `social-analyzer/run.py`),
  and tests prove an untrusted certificate is refused.
- The identifier is passed to the tool on standard input, never on the command
  line, so it does not show in process lists.
- Each tool runs with an empty home and working directory, a minimal
  environment and no proxy settings. Temporary files are deleted afterwards.
- Sites or lookups that fail are counted and shown as "could not be checked".
  **"Could not be checked" never means "nothing exists".**
- Bot checks (Cloudflare, captcha) are reported and **never bypassed**.
- SA ID numbers, card or bank numbers, and medical text are refused, both in
  ClaimTrace and in the worker.
- Results are kept for at most 7 days. ClaimTrace deletes the worker's copy as
  soon as it has pulled the results.
- **No result shows that an account belongs to the claimant or the deceased.**
  Every result is an UNVERIFIED lead. When two tools find the same profile URL,
  it is recorded once with "Also found by …". That is shown to the
  investigator but never raises confidence automatically.

**Maigret 0.6.7**

- Searches usernames only, on a reviewed list of 8,571 sites. Sites are
  removed from the list if they:
  - are disabled upstream,
  - lack HTTPS,
  - use bot protection (Cloudflare, TLS fingerprinting and similar),
  - need logins, cookies or custom headers,
  - use POST, Tor or I2P,
  - fall in a sensitive category: adult, dating, gambling, medicine,
    psychology, religion, esoteric, hacking, firearms, parenting, military,
    geosocial (location check-ins), crypto, NFT or trading.
- Always runs with `--no-autoupdate --no-recursion --no-extracting`. Never
  uses the Cloudflare-bypass, proxy, cookie, AI, permutation, domain or
  self-check options.

**Social Analyzer 0.45**

- Searches usernames only, on a reviewed list of 823 of 999 sites. Removed:
  - adult or nsfw sites;
  - dating, health, religion, gambling, finance/crypto, military/weapons,
    politics/government and children/parenting sites;
  - uncategorised sites;
  - sites flagged upstream.
- Fast mode, "find" method, good matches only.
- No screenshots, metadata, extraction or logs. Page text and titles are never
  returned, only the profile URL, the detection rate and the site category.
- The upstream program file is hash-checked, and the worker never lets it
  download a replacement site list.

**SpiderFoot (master 0f815a2, reports 4.0.0)**

- Only these modules are loaded:
  - e-mail: `sfp_gravatar` (sends only an MD5 hash of the address) and
    `sfp_debounce` (disposable-mail check);
  - phone: `sfp_phone` (carrier, offline);
  - username: `sfp_keybase`.
- `sfp_github` was reviewed and **rejected**. It downloads repository lists
  of every account in a GitHub user search, which means unrelated people.
- **First hop only.** If Gravatar lists another e-mail or username, nothing
  is searched for it. Only the approved identifier is sent anywhere, and
  only findings derived directly from it are kept.
- Kept: accounts that the identifier's owner linked publicly (Gravatar,
  Keybase proofs), the phone carrier, and the disposable-mail flag.
  Everything else is dropped: names, locations, crypto addresses, PGP keys,
  raw API data.
- No web UI, CLI, correlation rules, or TLD/WhatsMyName downloads. The
  SpiderFoot database lives in a temporary directory that is deleted after
  each job.

## Licences

- **Maigret, SpiderFoot** and almost all of their dependencies are permissive
  (MIT, BSD, Apache, ISC, PSF).
- Weak copyleft, used unmodified as installed packages:
  - `pycountry` (LGPL-2.1-only);
  - `certifi`, `publicsuffixlist` (MPL-2.0);
  - `tld` (used under LGPL-2.1).
- **Social Analyzer is AGPL-3.0** (owner decision 2026-12-07).
  - It runs as a separate process, and `run.py` is itself AGPL-3.0-only.
  - ClaimTrace exchanges only JSON with it.
  - Network users must be able to get the exact source. See
    `osint-worker/social-analyzer/NOTICE.md`.
  - This is an engineering position, not legal advice. Have counsel confirm
    it before commercial distribution.
- Keep every text in `osint-worker/notices/` with any copy of the worker.

## Known open points

- `soupsieve` is pinned to 4.1.4 because 2.10 has three advisories
  (GHSA-mmhr-3c5m-f64f, GHSA-7g44-g9rc-x53w, GHSA-6655-6qjp-jx7x). The
  vulnerable CSS-selector code is reached only by Maigret's page extraction,
  which ClaimTrace switches off. Version 4.1.4 needs Python 3.11.5 or newer,
  and the build sandbox only had 3.11.2. **Run the opt-in tests on the worker
  host once** (commands below) to confirm the tools work with 4.1.4.
- Gravatar, Debounce and Keybase were not reachable from the build sandbox.
  Their live behaviour is still to be demonstrated on the approved host.
- SpiderFoot upstream has had no release since 2022.

## Checking a worker host (opt-in tests, local synthetic sites only)

```
OSINT_MAIGRET_TEST_BIN=/opt/claimtrace-osint/venv/bin/maigret \
OSINT_SA_TEST_PYTHON=/opt/claimtrace-osint/sa-venv/bin/python \
OSINT_SPIDERFOOT_TEST_DIR=/opt/claimtrace-osint/spiderfoot-0f815a203afebf05c98b605dba5cf0475a0ee5fd \
OSINT_SPIDERFOOT_TEST_PYTHON=/opt/claimtrace-osint/sf-venv/bin/python \
node node_modules/tsx/dist/cli.mjs --test server/osintTools.test.ts server/osintWorker.test.ts
```
