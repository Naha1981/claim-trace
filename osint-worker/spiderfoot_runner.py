#!/usr/bin/env python3
"""ClaimTrace OSINT worker: restricted SpiderFoot runner.

Runs SpiderFoot's own scan engine (sfscan.SpiderFootScanner) and modules from a
pinned, hash-verified source tree, with only the reviewed modules for the
identifier type loaded. The web UI (CherryPy/Mako/secure) is never imported.

Usage:
  spiderfoot_runner.py <spiderfoot_dir> <manifest.json> <data_dir>
  stdin: {"type": "email"|"phone"|"username", "value": "..."}
  (the identifier is read from stdin so it never appears in the process list)

Prints one JSON object on stdout. Exit 0 on success.
Licence: same as ClaimTrace (this wrapper contains no SpiderFoot code).
"""
import hashlib
import json
import logging
import os
import re
import sqlite3
import sys
import uuid

# Reviewed allowlist: identifier type -> SpiderFoot modules.
# Every module here is free, keyless, not Tor, not breach/leak data.
MODULES = {
    "email": ["sfp_gravatar", "sfp_debounce"],
    "phone": ["sfp_phone"],
    # sfp_github is excluded: for a username it downloads the repository
    # lists of every account GitHub's user search returns (unrelated people).
    "username": ["sfp_keybase"],
}
TARGET_TYPES = {"email": "EMAILADDR", "phone": "PHONE_NUMBER", "username": "USERNAME"}
# Only these result types leave the runner. Location (GEOINFO), raw API
# payloads (RAW_RIR_DATA), additional e-mails/phones, PGP keys and bitcoin
# addresses are dropped (data minimisation).
KEEP = {
    "ACCOUNT_EXTERNAL_OWNED": "possible_account",
    "SOCIAL_MEDIA": "possible_account",
    "PUBLIC_CODE_REPO": "possible_account",
    "PROVIDER_TELCO": "phone_carrier",
    "EMAILADDR_DISPOSABLE": "disposable_email",
}
USER_AGENT = "ClaimTrace-OSINT/1.0 (insurer-approved claim verification)"


def fail(code):
    print(json.dumps({"error": code}))
    sys.exit(2)


def verify_tree(root, manifest_path):
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    for rel, digest in manifest["files"].items():
        full = os.path.realpath(os.path.join(root, rel))
        if not full.startswith(os.path.realpath(root) + os.sep):
            fail("SPIDERFOOT_MANIFEST_INVALID")
        try:
            with open(full, "rb") as f:
                if hashlib.sha256(f.read()).hexdigest() != digest:
                    fail("SPIDERFOOT_SOURCE_HASH_MISMATCH")
        except OSError:
            fail("SPIDERFOOT_SOURCE_MISSING")
    return manifest


def url_of(data):
    m = re.search(r"<SFURL>(https://[^<\s]+)</SFURL>", data) or re.search(r"URL: (https://\S+)", data) or re.search(r"(https://\S+)", data)
    return m.group(1) if m else None


def main():
    if len(sys.argv) != 4:
        fail("USAGE")
    root, manifest_path, data_dir = sys.argv[1:]
    try:
        request = json.loads(sys.stdin.read(4096))
        kind, value = request["type"], request["value"]
        if not isinstance(value, str) or not 3 <= len(value) <= 254:
            raise ValueError()
    except Exception:
        fail("INVALID_REQUEST")
    if kind not in MODULES:
        fail("IDENTIFIER_TYPE_NOT_SUPPORTED")
    manifest = verify_tree(root, manifest_path)
    os.environ["SPIDERFOOT_DATA"] = data_dir
    os.environ["SPIDERFOOT_CACHE"] = os.path.join(data_dir, "cache")
    os.makedirs(os.environ["SPIDERFOOT_CACHE"], exist_ok=True)
    # Count module errors (network/TLS/API failures) without keeping any log
    # text: messages can contain the identifier. Nothing is printed.
    error_counts = {}

    class ErrorCounter(logging.Handler):
        def emit(self, record):
            if record.levelno >= logging.ERROR:
                mod = record.name.split(".")[-1]
                error_counts[mod] = error_counts.get(mod, 0) + 1

    sf_log = logging.getLogger("spiderfoot")
    sf_log.setLevel(logging.ERROR)
    sf_log.propagate = False
    sf_log.addHandler(ErrorCounter())
    logging.getLogger().addHandler(logging.NullHandler())
    sys.path.insert(0, root)
    os.chdir(root)

    import publicsuffixlist  # noqa: E402  bundled list; no download at start-up
    from spiderfoot import SpiderFootDb, SpiderFootHelpers  # noqa: E402
    from sfscan import SpiderFootScanner  # noqa: E402

    wanted = MODULES[kind]
    allowed_files = set(wanted + ["sfp__stor_db"])
    ignore = [f for f in os.listdir(os.path.join(root, "modules")) if f.startswith("sfp_") and f[:-3] not in allowed_files]
    modules = SpiderFootHelpers.loadModulesAsDict(os.path.join(root, "modules"), ignore)
    if set(modules) != allowed_files:
        fail("SPIDERFOOT_MODULE_SET_UNEXPECTED")

    psl = os.path.join(os.path.dirname(publicsuffixlist.__file__), "public_suffix_list.dat")
    config = {
        "_debug": False,
        "_maxthreads": 2,
        "__logging": True,  # only the in-memory ErrorCounter receives records
        "__outputfilter": None,  # upstream strict filter is broken; we filter below
        "_useragent": USER_AGENT,
        "_dnsserver": "",
        "_fetchtimeout": 10,
        "_internettlds": "@" + psl,
        "_internettlds_cache": 72,
        "_genericusers": ",".join(SpiderFootHelpers.usernamesFromWordlists(["generic-usernames"])),
        "__database": os.path.join(data_dir, "spiderfoot.db"),
        "__modules__": modules,
        "__correlationrules__": [],
        "_socks1type": "",
        "_socks2addr": "",
        "_socks3port": "",
        "_socks4user": "",
        "_socks5pwd": "",
    }
    for name in modules:
        if "_maxthreads" in modules[name]["opts"]:
            modules[name]["opts"]["_maxthreads"] = 2

    # First-hop only: a lookup module may act on the approved identifier
    # (the event created directly from ROOT) but never on e-mails, phone
    # numbers or usernames it or another module discovered. Those belong to
    # other people or were not approved, so they are never sent anywhere.
    import importlib  # noqa: E402

    def first_hop_only(handle):
        def guarded(self, event):
            src = getattr(event, "sourceEvent", None)
            if src is None or src.eventType != "ROOT":
                return None
            return handle(self, event)
        return guarded

    for name in wanted:
        cls = getattr(importlib.import_module("modules." + name), name)
        if not getattr(cls.handleEvent, "_claimtrace_guarded", False):
            cls.handleEvent = first_hop_only(cls.handleEvent)
            cls.handleEvent._claimtrace_guarded = True

    SpiderFootDb(config, init=True)
    scan_id = str(uuid.uuid4())
    SpiderFootScanner("claimtrace", scan_id, value, TARGET_TYPES[kind], list(allowed_files), config, start=True)

    con = sqlite3.connect(config["__database"])
    status = con.execute("SELECT status FROM tbl_scan_instance WHERE guid = ?", (scan_id,)).fetchone()
    # Keep only findings derived directly from the approved identifier.
    rows = con.execute(
        "SELECT r.type, r.data, r.module FROM tbl_scan_results r JOIN tbl_scan_results t"
        " ON t.scan_instance_id = r.scan_instance_id AND r.source_event_hash = t.hash"
        " WHERE r.scan_instance_id = ? AND t.source_event_hash = 'ROOT'",
        (scan_id,),
    ).fetchall()
    con.close()
    results, seen = [], set()
    for etype, data, module in rows:
        if etype not in KEEP or module not in wanted:
            continue
        data = str(data)
        item = {"kind": KEEP[etype], "event_type": etype, "module": module}
        if KEEP[etype] == "possible_account":
            url = url_of(data)
            if not url:
                continue
            item["url"] = url[:500]
            item["label"] = data.split("\n")[0].split("<SFURL>")[0].strip(" :")[:120]
        elif etype == "PROVIDER_TELCO":
            item["value"] = data[:80]
        else:
            item["value"] = "disposable e-mail provider"
        key = json.dumps(item, sort_keys=True)
        if key not in seen:
            seen.add(key)
            results.append(item)
    print(json.dumps({
        "spiderfoot_version": manifest.get("version"),
        "modules": wanted,
        "scan_status": status[0] if status else None,
        "results": results[:200],
        "module_errors": {m: n for m, n in error_counts.items() if m in wanted},
        "fetch_failures": error_counts.get("sflib", 0),  # HTTP/TLS failures
    }))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
