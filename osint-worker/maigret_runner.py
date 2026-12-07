#!/usr/bin/env python3
"""ClaimTrace OSINT worker: Maigret launcher with HTTPS verification locked on.

Maigret 0.6.7 (maigret/checking.py) creates its TLS context and then sets
check_hostname = False and verify_mode = CERT_NONE, i.e. it does not verify
certificates. ClaimTrace never disables TLS verification, so this launcher
replaces ssl.create_default_context with a context whose verification
settings cannot be lowered, then runs Maigret's normal CLI entry point.
Upstream files are not edited.

It also writes error statistics (sites checked / sites that could not be
checked, by Maigret's own error grouping) to $CLAIMTRACE_MAIGRET_STATS, so
ClaimTrace can say "N sites could not be checked" instead of treating a
missing lead as "not found". No identifier is written to that file.

Usage: maigret_runner.py <maigret CLI arguments...>
Licence: same as ClaimTrace (no Maigret code is contained here).
"""
import os
import ssl
import sys


class LockedTLSContext(ssl.SSLContext):
    """TLS client context that always verifies the certificate and hostname."""

    @property
    def verify_mode(self):
        return super().verify_mode

    @verify_mode.setter
    def verify_mode(self, _value):
        ssl.SSLContext.verify_mode.__set__(self, ssl.CERT_REQUIRED)

    @property
    def check_hostname(self):
        return super().check_hostname

    @check_hostname.setter
    def check_hostname(self, _value):
        ssl.SSLContext.check_hostname.__set__(self, True)


def locked_default_context(purpose=ssl.Purpose.SERVER_AUTH, *, cafile=None, capath=None, cadata=None):
    ctx = LockedTLSContext(ssl.PROTOCOL_TLS_CLIENT)
    ssl.SSLContext.check_hostname.__set__(ctx, True)
    ssl.SSLContext.verify_mode.__set__(ctx, ssl.CERT_REQUIRED)
    bundle = os.environ.get("SSL_CERT_FILE")
    if cafile or capath or cadata:
        ctx.load_verify_locations(cafile, capath, cadata)
    elif bundle:
        ctx.load_verify_locations(cafile=bundle)
    else:
        ctx.load_default_certs(purpose)
    return ctx


ssl.create_default_context = locked_default_context

def record_error_stats():
    from maigret import errors

    original = errors.extract_and_group
    target = os.environ.get("CLAIMTRACE_MAIGRET_STATS")

    def extract_and_group(search_res):
        groups = original(search_res)
        if target:
            import json

            with open(target, "w", encoding="utf-8") as f:
                json.dump({
                    "sites_checked": len(search_res),
                    "sites_failed": sum(g["count"] for g in groups),
                    "error_types": {str(g["err"]): g["count"] for g in groups},
                }, f)
        return groups

    errors.extract_and_group = extract_and_group


if __name__ == "__main__":
    record_error_stats()
    from maigret.maigret import run

    sys.argv = ["maigret"] + sys.argv[1:]
    run()
