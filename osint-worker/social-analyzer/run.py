#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-only
#
# ClaimTrace OSINT worker: restricted runner for qeeqbox/social-analyzer 0.45.
#
# This file imports and runs Social Analyzer (AGPL-3.0), so it is licensed
# under the GNU Affero General Public License v3.0 only, separately from the
# rest of ClaimTrace. It runs as its own process; ClaimTrace talks to it only
# through stdin/stdout JSON. Source for everything executed: this file plus
# the unmodified upstream wheel (social_analyzer-0.45-py3-none-any.whl,
# sha256 3f47114ceb1e5c4adeddf4dff67c50e9a96dbd379b403caad2608e6b24ff7a7b,
# https://github.com/qeeqbox/social-analyzer). See NOTICE.md.
#
# Restrictions applied at run time (upstream files are not edited):
#  - HTTPS certificate verification is forced ON (upstream sends verify=False).
#  - Only https:// URLs may be requested; no downloads of detection updates.
#  - Screenshots/Selenium (galeodes) and language guessing (langdetect) are
#    replaced by stubs that cannot run.
#  - Only a reviewed site list is used; metadata/extraction are off; page
#    text and titles are never returned.
#
# Usage: run.py <reviewed_sites.json> <top_n> <workers>
#        stdin: {"username": "..."}
import hashlib
import importlib
import importlib.util
import json
import os
import re
import sys
import types

UPSTREAM_MAIN_SHA256 = "5a04fc302fa1b2a4f4c7cc108244282104eb5bfa9a4a5166411486425dead4ec"
USER_AGENT = "ClaimTrace-OSINT/1.0 (insurer-approved claim verification)"


def fail(code):
    print(json.dumps({"error": code}))
    sys.stdout.flush()
    sys.exit(2)


def stub_modules():
    galeodes = types.ModuleType("galeodes")

    class Galeodes:  # screenshots are never allowed
        def __init__(self, *a, **k):
            raise RuntimeError("screenshots disabled by ClaimTrace policy")

    galeodes.Galeodes = Galeodes
    langdetect = types.ModuleType("langdetect")

    def detect(_text):  # language is not used as a signal
        raise RuntimeError("language detection disabled by ClaimTrace policy")

    langdetect.detect = detect
    sys.modules["galeodes"] = galeodes
    sys.modules["langdetect"] = langdetect


def force_tls():
    import requests

    original = requests.sessions.Session.request
    bundle = os.environ.get("REQUESTS_CA_BUNDLE") or True

    def request(self, method, url, *args, **kwargs):
        if not str(url).lower().startswith("https://"):
            raise requests.exceptions.InvalidURL("ClaimTrace policy: https only")
        kwargs["verify"] = bundle
        kwargs["proxies"] = {"http": None, "https": None}
        return original(self, method, url, *args, **kwargs)

    requests.sessions.Session.request = request
    requests.sessions.Session.trust_env = False


def main():
    if len(sys.argv) != 4:
        fail("USAGE")
    sites_path, top, workers = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    try:
        username = json.loads(sys.stdin.read(4096))["username"]
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{1,63}", username):
            raise ValueError()
    except Exception:
        fail("INVALID_REQUEST")
    if not os.path.isfile(sites_path):
        fail("SOCIAL_ANALYZER_SITES_MISSING")  # never let upstream download one
    stub_modules()
    force_tls()
    spec = importlib.util.find_spec("social-analyzer")
    if spec is None or not spec.submodule_search_locations:
        fail("SOCIAL_ANALYZER_NOT_INSTALLED")
    pkg = list(spec.submodule_search_locations)[0]
    with open(os.path.join(pkg, "__main__.py"), "rb") as f:
        if hashlib.sha256(f.read()).hexdigest() != UPSTREAM_MAIN_SHA256:
            fail("SOCIAL_ANALYZER_SOURCE_HASH_MISMATCH")
    if not os.path.isfile(os.path.join(pkg, "data", "languages.json")):
        fail("SOCIAL_ANALYZER_DATA_MISSING")
    module = importlib.import_module("social-analyzer.__main__")
    sa = module.SocialAnalyzer(silent=True)
    sa.sites_path = sites_path
    sa.workers = max(1, min(workers, 15))
    sa.headers = {"User-Agent": USER_AGENT}
    out = sa.run_as_object(
        username=username, websites="all", mode="fast", method="find",
        filter="good", profiles="detected,failed", output="json",
        options="link,rate,status,title,type", silent=True, logs=False,
        metadata=False, extract=False, screenshots=False, top=str(top),
        timeout=0, trim=True,
    )
    leads, bot_checks = [], 0
    for item in (out or {}).get("detected", []):
        link = str(item.get("link", ""))
        if item.get("title") == "filtered":
            bot_checks += 1  # Cloudflare/captcha page: reported, never bypassed
            continue
        if not link.startswith("https://"):
            continue
        leads.append({
            "url": link[:500],
            "rate": str(item.get("rate", ""))[:10],
            "status": str(item.get("status", ""))[:10],
            "type": str(item.get("type", ""))[:120],
        })
    failed = len((out or {}).get("failed", []))  # unreachable: absence means nothing
    print(json.dumps({"social_analyzer_version": "0.45", "leads": leads[:500], "bot_checks_detected": bot_checks, "sites_failed": failed}))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
