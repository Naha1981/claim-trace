# ClaimTrace OSINT worker: deployment guide

The OSINT worker runs Maigret on its own machine and returns *possible* public
profile links for approved usernames. The main ClaimTrace app never runs
Maigret. It sends a job only after a second person has approved the
identifier (four-eyes).

**Status (2026-12-07):** the worker has been built and tested on synthetic data
only. Maigret has only been run against a local fake website. **No live
search of real sites has been done or demonstrated.**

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

1. Install Node 24 and Python 3.10 or newer.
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

## Environment variables

| Variable | Required | Meaning |
|---|---|---|
| `OSINT_DATA_DIR` | yes | Private directory for the encrypted job store and the reviewed site list |
| `OSINT_TOKEN_FILE` | yes | Service key file (mode 0600) |
| `OSINT_MAIGRET_BIN` | yes | Absolute path to the venv `maigret` binary |
| `OSINT_MAIGRET_DATA_JSON` | yes | Path to the bundled Maigret `data.json` (hash-checked) |
| `OSINT_EGRESS_APPROVAL_REF` | yes | Your written approval reference for outbound searching from this host |
| `OSINT_PROFILE` | no | `small`: top 150 sites, 6 connections, queue of 10. Default: 300 sites, 12 connections, queue of 20 |
| `OSINT_PORT` | no | Default 3910. Put HTTPS (a reverse proxy) in front of it |

Start the worker with `node --import tsx osint-worker/main.mjs`, run from the repository root.

## Connecting ClaimTrace

On the ClaimTrace server, set:

- `CLAIMTRACE_OSINT_URL`: the HTTPS origin only, e.g. `https://osint.example.org/`.
  Plain HTTP, paths, query strings and credentials in the URL are refused.
- `CLAIMTRACE_OSINT_TOKEN_FILE`: the same key, in a 0600 file.

If these are not set, ClaimTrace Intelligence still works for death-notice
capture, review and dossiers. Approved searches are then recorded as
`NOT_SUBMITTED` and can be retried later.

## What the worker will and will not do

- It searches **usernames only**, with Maigret 0.6.7 on a reviewed list of
  8,571 sites. Sites are removed from the list if they:
  - are disabled upstream,
  - lack HTTPS,
  - use bot protection (Cloudflare, TLS fingerprinting and similar),
  - need logins, cookies or custom headers,
  - use POST, Tor or I2P,
  - fall in a sensitive category: adult, dating, gambling, medicine,
    psychology, religion, esoteric, hacking, firearms, parenting, military,
    geosocial (location check-ins), crypto, NFT or trading.
- It always runs Maigret with `--no-autoupdate --no-recursion --no-extracting`
  and an empty HOME and working directory. It never uses the
  Cloudflare-bypass, proxy, cookie, AI, permutation, domain or self-check
  options.
- It refuses SA ID numbers, card or bank numbers, and medical text, both in
  ClaimTrace and in the worker.
- It keeps results for at most 7 days. ClaimTrace deletes the worker's copy as
  soon as it has pulled the results.
- A result means a profile URL answered for that username. **It does not mean
  the account belongs to the claimant or the deceased.**

## Held or skipped tools

- **SpiderFoot: held.** Its last release (v4.0, 2022) and master branch (2023)
  pin `cryptography<4`, `pyOpenSSL<22` and `PyPDF2<2`, which have published
  security vulnerabilities. Before it can be added, the owner must sign off on
  either a maintained fork or a reviewed, updated dependency set.
- **Social Analyzer: skipped** by owner decision (AGPL-3.0).

## Licences

Maigret and almost all of its dependencies are permissive (MIT, BSD, Apache,
ISC, PSF). Two are weak copyleft and are used unmodified, as installed
packages: `pycountry` (LGPL-2.1-only) and `certifi` (MPL-2.0). No source
changes are made to either, so no copyleft obligation for ClaimTrace code
arises. Keep their licence texts with any redistribution.
