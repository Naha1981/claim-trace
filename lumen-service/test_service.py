"""Tests for the ClaimTrace Lumen service (Phase 1).

Run from lumen-service/:  python -m unittest test_service -v
Covers: assertion verification (valid/expired/tampered/wrong-audience),
compiler intents, and end-to-end behaviour against a threaded server —
including the planted shared-banking pattern, dataset refusal, and the
honest unsupported-question state. All data is synthetic.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import threading
import time
import unittest
import urllib.request
from http.server import ThreadingHTTPServer

os.environ.setdefault("CLAIMTRACE_LUMEN_SERVICE_SECRET", "test-secret-for-lumen-unit-tests-0123456789")

from app import DATASET, Workbench, make_handler, verify_assertion  # noqa: E402
from compiler import compile_question  # noqa: E402

SECRET = os.environ["CLAIMTRACE_LUMEN_SERVICE_SECRET"]


def sign(payload: dict, secret: str = SECRET) -> str:
    raw = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    sig = hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return f"{raw}.{sig}"


def good_assertion(**overrides) -> str:
    payload = {
        "v": 1,
        "tenant_id": "ten_demo",
        "user_id": "usr_test",
        "role": "investigator",
        "aud": "claimtrace-lumen",
        "exp": int(time.time()) + 60,
    }
    payload.update(overrides)
    return sign(payload)


class AssertionTests(unittest.TestCase):
    def test_valid_assertion_passes(self):
        self.assertIsNotNone(verify_assertion(good_assertion(), SECRET))

    def test_expired_assertion_rejected(self):
        self.assertIsNone(verify_assertion(good_assertion(exp=int(time.time()) - 5), SECRET))

    def test_tampered_signature_rejected(self):
        raw, _, sig = good_assertion().rpartition(".")
        bad = f"{raw}.{'0' * len(sig)}"
        self.assertIsNone(verify_assertion(bad, SECRET))

    def test_wrong_audience_rejected(self):
        self.assertIsNone(verify_assertion(good_assertion(aud="someone-else"), SECRET))

    def test_wrong_secret_rejected(self):
        self.assertIsNone(verify_assertion(good_assertion(), "another-secret-0123456789abcdef"))


class CompilerTests(unittest.TestCase):
    def test_banking_question_compiles(self):
        c = compile_question("Which banking references are shared across different insured persons?", "2026-12")
        self.assertIsNotNone(c)
        self.assertEqual(c.intent, "banking_patterns")
        self.assertIn("bank_token", c.sql)

    def test_financial_question_keeps_measures_separate(self):
        c = compile_question("What cash has actually been recovered?", "2026-12")
        self.assertIsNotNone(c)
        for col in ("exposure_cents", "verified_cents", "recovered_cents"):
            self.assertIn(col, c.sql)

    def test_unknown_question_unsupported(self):
        self.assertIsNone(compile_question("Tell me about the weather in Polokwane", "2026-12"))


class ServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workbench = Workbench()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(cls.workbench))
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def _post(self, path: str, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                return res.status, json.loads(res.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def test_health(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=10) as res:
            body = json.loads(res.read())
        self.assertTrue(body["ok"])
        self.assertEqual(body["datasets"], [DATASET])

    def test_ask_without_assertion_refused(self):
        status, _ = self._post("/v1/ask", {"question": "banking?", "dataset": DATASET})
        self.assertEqual(status, 401)

    def test_banking_pattern_found_in_data(self):
        status, body = self._post("/v1/ask", {
            "assertion": good_assertion(),
            "question": "Which banking references are shared across different insured persons?",
            "dataset": DATASET,
        })
        self.assertEqual(status, 200, body)
        self.assertFalse(body["unsupported"])
        self.assertGreaterEqual(body["row_count"], 1)
        tokens = [r["banking_reference"] for r in body["rows"]]
        self.assertIn("BNK-51ED02AA", tokens)
        shared = next(r for r in body["rows"] if r["banking_reference"] == "BNK-51ED02AA")
        self.assertGreaterEqual(shared["insured_persons"], 2)
        self.assertIn("SELECT", body["sql"])

    def test_non_synthetic_dataset_refused(self):
        status, body = self._post("/v1/ask", {
            "assertion": good_assertion(),
            "question": "banking?",
            "dataset": "insurer-prod",
        })
        self.assertEqual(status, 400)
        self.assertEqual(body["code"], "DATASET_NOT_AVAILABLE")

    def test_unsupported_question_is_honest(self):
        status, body = self._post("/v1/ask", {
            "assertion": good_assertion(),
            "question": "Predict next month's fraud rate",
            "dataset": DATASET,
        })
        self.assertEqual(status, 200)
        self.assertTrue(body["unsupported"])
        self.assertTrue(body["supported_questions"])

    def test_financial_measures_separate(self):
        status, body = self._post("/v1/ask", {
            "assertion": good_assertion(),
            "question": "What potential exposure has been identified and what has been verified?",
            "dataset": DATASET,
        })
        self.assertEqual(status, 200, body)
        self.assertEqual(body["intent"], "financial_measures")
        measures = [c for c in body["columns"] if c.endswith("_cents")]
        self.assertEqual(len(measures), 4)
        self.assertIn("month", body["columns"])  # dimension column, measures stay separate


if __name__ == "__main__":
    unittest.main()
