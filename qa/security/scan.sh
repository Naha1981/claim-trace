#!/bin/bash
# Dynamic security scan of a local, disposable insurer server with Wapiti (pip install wapiti3).
# Nuclei was the planned scanner; its release binaries are served from a host this build sandbox
# cannot reach, so Wapiti (active injection, XSS, CRLF, file disclosure, header and cookie checks)
# stands in. Run Nuclei too from a machine that can download it.
#
#   qa/security/scan.sh http://127.0.0.1:3400 <bearer token of a signed-in user> <out dir>
#
# Two passes: signed out (what the internet sees) and signed in as one insurer user, with the
# routes in claimtrace-api.openapi.json. Only for local servers with synthetic data: the scan sends
# attack payloads and creates notes.
set -euo pipefail
BASE=${1:?base url}; TOKEN=${2:?token}; OUT=${3:?out dir}
case "$BASE" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "REFUSED: local disposable servers only"; exit 2;; esac
WAPITI=${WAPITI:-wapiti}
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT"
SPEC="$OUT/openapi.json"
sed "s#http://127.0.0.1:3400#$BASE#" "$HERE/claimtrace-api.openapi.json" > "$SPEC"
# ssrf and xxe need Wapiti's outside callback server (they crash where it cannot be reached);
# add them back with MODULES=... on a machine with normal internet access.
MODULES=${MODULES:-"backup,brute_login_form,buster,cookieflags,crlf,csp,csrf,exec,file,htaccess,http_headers,https_redirect,methods,permanentxss,redirect,sql,timesql,upload,xss"}
common=(--flush-session --scope folder -m "$MODULES" --max-scan-time "${MAX_SCAN:-900}" --max-attack-time "${MAX_ATTACK:-120}" -t 15 -f json --tasks 4)
echo "== signed out"
"$WAPITI" -u "$BASE/" --swagger "$SPEC" "${common[@]}" -H "Origin: $BASE" -o "$OUT/signed-out.json" > "$OUT/signed-out.log" 2>&1 || true
echo "== signed in"
"$WAPITI" -u "$BASE/" --swagger "$SPEC" "${common[@]}" -H "Origin: $BASE" -H "Authorization: Bearer $TOKEN" -o "$OUT/signed-in.json" > "$OUT/signed-in.log" 2>&1 || true
for f in signed-out signed-in; do
  python3 - "$OUT/$f.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
v = {k: len(x) for k, x in d.get("vulnerabilities", {}).items() if x}
a = {k: len(x) for k, x in d.get("anomalies", {}).items() if x}
print(sys.argv[1].rsplit('/',1)[-1], "requests:", d.get("infos", {}).get("crawled_pages_nbr"), "vulnerabilities:", v or "none", "anomalies:", a or "none")
PY
done
