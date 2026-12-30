"""ClaimTrace Intelligence Workbench — isolated Lumen service (Phase 1).

Genuine HoloViz Lumen 1.4.x integration: analytical snapshots are held in an
ephemeral DuckDB database exposed through Lumen's DuckDBSource, and compiled
SQL is executed via Lumen's own SQL source API. The service is read-only,
synthetic-data only, and never touches ClaimTrace's database.

Security contract (mirrors the Node proxy in server/lumenWorkbench.ts):
- Every /v1/* request carries a short-lived HMAC-signed assertion issued by
  ClaimTrace (audience "claimtrace-lumen", exp <= 120s). The browser never
  talks to this service directly, and no secret travels in URLs.
- Tenant, user and role come from the signed assertion only — never the body.
- Only the synthetic demo dataset exists in Phase 1; anything else is refused.

Run:  CLAIMTRACE_LUMEN_SERVICE_SECRET=... python app.py   (binds 127.0.0.1:5006)
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import duckdb
import lumen
from lumen.sources.duckdb import DuckDBSource

from compiler import PROMPT_LIBRARY, compile_question, supported_questions
from snapshot import SNAPSHOT_ID, build_snapshot, snapshot_fingerprint

SECRET = os.environ.get("CLAIMTRACE_LUMEN_SERVICE_SECRET", "")
HOST = os.environ.get("LUMEN_SERVICE_HOST", "127.0.0.1")
PORT = int(os.environ.get("LUMEN_SERVICE_PORT", "5006"))
AUDIENCE = "claimtrace-lumen"
DATASET = "synthetic-demo"
MAX_ROWS = 200


class Workbench:
    """Holds the snapshot in a Lumen DuckDBSource and executes compiled SQL."""

    def __init__(self) -> None:
        tables = build_snapshot()
        self.fingerprint = snapshot_fingerprint(tables)
        self.max_month = str(tables["claims"]["lodged_month"].max())
        self.counts = {name: int(len(df)) for name, df in tables.items()}
        tmpdir = tempfile.mkdtemp(prefix="claimtrace-lumen-")
        self.db_path = os.path.join(tmpdir, "snapshot.duckdb")
        con = duckdb.connect(self.db_path)
        for name, df in tables.items():
            con.register(f"_src_{name}", df)
            con.execute(f"CREATE TABLE {name} AS SELECT * FROM _src_{name}")
        con.close()
        # Genuine Lumen source over the snapshot database.
        self.source = DuckDBSource(uri=self.db_path)

    def ask(self, question: str) -> dict:
        compiled = compile_question(question, self.max_month)
        base = {
            "dataset": DATASET,
            "snapshot_id": SNAPSHOT_ID,
            "snapshot_fingerprint": self.fingerprint,
            "data_months": f"{min(self.counts and ['2026-07'] or [''])}..{self.max_month}",
            "question": question,
        }
        if compiled is None:
            return {
                **base,
                "unsupported": True,
                "explanation_level": "Not found",
                "explanation": (
                    "This pilot understands a fixed set of analytical question forms (no external AI model "
                    "is called). Try one of the supported questions, or rephrase using banking, provider, "
                    "evidence, traffic-light, waiting-period or financial-outcome terms."
                ),
                "supported_questions": supported_questions(),
                "sql": None,
                "columns": [],
                "rows": [],
                "row_count": 0,
                "chart": None,
            }
        df = self.source.execute(compiled.sql)
        rows = []
        for record in df.to_dict("records")[:MAX_ROWS]:
            rows.append({k: _jsonable(v) for k, v in record.items()})
        return {
            **base,
            "unsupported": False,
            "intent": compiled.intent,
            "title": compiled.title,
            "sql": compiled.sql,
            "columns": list(df.columns),
            "rows": rows,
            "row_count": int(len(df)),
            "truncated": bool(len(df) > MAX_ROWS),
            "chart": {"type": compiled.chart_type, "title": compiled.title},
            "explanation_level": compiled.explanation_level,
            "explanation": compiled.explanation,
            "engine": f"lumen {lumen.__version__} / duckdb via DuckDBSource",
        }


def _jsonable(value):
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    return str(value)


def verify_assertion(assertion: str, secret: str, now: float | None = None) -> dict | None:
    """Verify 'payloadB64url.hexHmac' assertion. Returns payload or None."""
    if not assertion or "." not in assertion or not secret:
        return None
    payload_b64, _, signature = assertion.rpartition(".")
    expected = hmac.new(secret.encode(), payload_b64.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        return None
    try:
        import base64

        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode()))
    except Exception:
        return None
    if payload.get("aud") != AUDIENCE:
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp <= (now if now is not None else time.time()):
        return None
    if not payload.get("tenant_id") or not payload.get("user_id"):
        return None
    return payload


def make_handler(workbench: Workbench):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):  # keep service logs free of request detail
            pass

        def _send(self, status: int, body: dict) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _assertion(self) -> dict | None:
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b"{}"
            try:
                body = json.loads(raw or b"{}")
            except Exception:
                body = {}
            return body

        def do_GET(self):  # noqa: N802 (http.server naming)
            if self.path == "/health":
                self._send(200, {
                    "ok": True,
                    "service": "claimtrace-lumen",
                    "lumen_version": lumen.__version__,
                    "datasets": [DATASET],
                    "snapshot_id": SNAPSHOT_ID,
                    "counts": workbench.counts,
                })
                return
            self._send(404, {"code": "NOT_FOUND", "error": "Unknown path."})

        def do_POST(self):  # noqa: N802
            if self.path == "/v1/prompts":
                body = self._assertion()
                if verify_assertion(str(body.get("assertion", "")), SECRET) is None:
                    self._send(401, {"code": "ASSERTION_INVALID", "error": "Signed assertion required."})
                    return
                groups = [{"name": name, "questions": qs} for name, qs in PROMPT_LIBRARY]
                self._send(200, {"groups": groups, "dataset": DATASET})
                return
            if self.path != "/v1/ask":
                self._send(404, {"code": "NOT_FOUND", "error": "Unknown path."})
                return
            body = self._assertion()
            claims = verify_assertion(str(body.get("assertion", "")), SECRET)
            if claims is None:
                self._send(401, {"code": "ASSERTION_INVALID", "error": "Signed assertion required or expired."})
                return
            if body.get("dataset") != DATASET:
                self._send(400, {
                    "code": "DATASET_NOT_AVAILABLE",
                    "error": "Phase 1 serves the synthetic demo dataset only. Insurer datasets require separate approval.",
                })
                return
            question = str(body.get("question", "")).strip()
            if not question or len(question) > 500:
                self._send(400, {"code": "QUESTION_INVALID", "error": "Enter a question up to 500 characters."})
                return
            try:
                result = workbench.ask(question)
            except Exception as exc:  # never leak internals to the caller
                self._send(500, {"code": "ANALYSIS_FAILED", "error": f"The analysis could not be completed ({type(exc).__name__})."})
                return
            result["asserted_tenant"] = claims.get("tenant_id")
            self._send(200, result)

    return Handler


def main() -> None:
    if len(SECRET) < 16:
        raise SystemExit("CLAIMTRACE_LUMEN_SERVICE_SECRET must be set (16+ characters). Refusing to start unsecured.")
    workbench = Workbench()
    server = ThreadingHTTPServer((HOST, PORT), make_handler(workbench))
    print(f"claimtrace-lumen listening on {HOST}:{PORT} (lumen {lumen.__version__}, snapshot {SNAPSHOT_ID})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
