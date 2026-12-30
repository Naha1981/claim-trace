"""Deterministic synthetic snapshot for the ClaimTrace Intelligence Workbench pilot.

Builds a small, bounded analytical dataset (540 claims over six months) that mirrors
ClaimTrace concepts — traffic-light outcomes, the 16 qualification checks, evidence
completeness and the four separate financial measures — using pseudonymous tokens
instead of any real identifiers. One banking token is deliberately shared across
several insured persons so the worked example (banking-pattern discovery) is real
in the data, not scripted in the answers.

Synthetic data only. This module never reads ClaimTrace's production database.
"""

from __future__ import annotations

import hashlib
import random
from datetime import date, timedelta

import pandas as pd

SNAPSHOT_ID = "synthetic-demo-20261230-r1"
SEED = 20261230
CLAIM_COUNT = 540
MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]

CHECK_IDS = [
    "PK-01", "S-01", "DF-01", "H-01", "H-02", "H-03",
    "S-02", "S-03", "S-04", "S-05", "S-06", "S-07", "S-08", "S-09",
    "C-01", "XC-01",
]
CHECK_WEIGHTS = [3, 10, 6, 9, 7, 5, 6, 7, 5, 5, 4, 4, 4, 4, 3, 3]

DOC_TYPES = [
    "Death certificate (BI-1663)",
    "Identity document",
    "Bank statement",
    "Proof of residential address",
    "Burial order",
    "Policy schedule excerpt",
]
DOC_PRESENT_P = {
    "Death certificate (BI-1663)": 0.94,
    "Identity document": 0.90,
    "Bank statement": 0.72,
    "Proof of residential address": 0.84,
    "Burial order": 0.88,
    "Policy schedule excerpt": 0.86,
}

PROVIDERS = [f"PROVIDER-{i:02d}" for i in range(1, 9)]
SHARED_BANK_TOKEN = "BNK-51ED02AA"
SHARED_PHONE_TOKEN = "PHN-88C41D07"


def _token(rng: random.Random, prefix: str) -> str:
    return f"{prefix}-{rng.getrandbits(32):08X}"


def build_snapshot() -> dict[str, pd.DataFrame]:
    rng = random.Random(SEED)
    claims: list[dict] = []
    findings: list[dict] = []
    evidence: list[dict] = []
    financials: list[dict] = []

    insured_pool = [f"INS-{i:04d}" for i in range(1, 431)]
    bank_pool = [_token(rng, "BNK") for _ in range(900)]
    phone_pool = [_token(rng, "PHN") for _ in range(900)]

    # Deliberate plants (indices into the generated claims):
    # - claims 10..13 share BNK-51ED02AA across three insured persons (banking pattern)
    # - claims 20..21 share PHN-88C41D07 across two insured persons (phone pattern)
    # - claims 30..34 sit on the waiting-period boundary (84-97 days)
    shared_bank_idx = {10, 11, 12, 13}
    shared_bank_insured = {10: insured_pool[7], 11: insured_pool[7], 12: insured_pool[41], 13: insured_pool[96]}
    shared_phone_idx = {20, 21}
    boundary_idx = {30: 84, 31: 89, 32: 91, 33: 93, 34: 97}

    for i in range(CLAIM_COUNT):
        claim_id = f"SYN-CLM-{i + 1:04d}"
        month = MONTHS[rng.randrange(len(MONTHS))]
        year, mon = int(month[:4]), int(month[5:7])
        death = date(year, mon, rng.randint(1, 28))

        if i in boundary_idx:
            waiting_days = boundary_idx[i]
        else:
            waiting_days = rng.randint(0, 720)
        inception = death - timedelta(days=waiting_days)

        insured = shared_bank_insured.get(i) or rng.choice(insured_pool)
        if i in shared_bank_idx:
            bank_token = SHARED_BANK_TOKEN
        elif i in (11,):
            bank_token = SHARED_BANK_TOKEN
        else:
            bank_token = rng.choice(bank_pool)
        phone_token = SHARED_PHONE_TOKEN if i in shared_phone_idx else rng.choice(phone_pool)

        # PROVIDER-03 carries a higher lead rate so provider concentration is visible.
        provider = "PROVIDER-03" if rng.random() < 0.22 else rng.choice(PROVIDERS)
        product_class = rng.choices(["funeral", "microinsurance", "life"], weights=[58, 15, 27])[0]
        rag = rng.choices(["RED", "AMBER", "GREEN", "GREY"], weights=[18, 27, 45, 10])[0]
        status = rng.choices(
            ["awaiting_review", "in_investigation", "decided", "closed"],
            weights=[34, 22, 28, 16],
        )[0]

        claims.append({
            "claim_id": claim_id,
            "insured_token": insured,
            "bank_token": bank_token,
            "phone_token": phone_token,
            "beneficiary_token": rng.choice(insured_pool),
            "provider_id": provider,
            "product_class": product_class,
            "rag": rag,
            "status": status,
            "inception_date": inception.isoformat(),
            "death_date": death.isoformat(),
            "lodged_month": month,
            "waiting_days": waiting_days,
        })

        lead_bias = 1.9 if provider == "PROVIDER-03" else 1.0
        if rag == "RED":
            lead_bias *= 1.8
        n_findings = rng.choices([0, 1, 2, 3, 4], weights=[22, 30, 26, 15, 7])[0]
        seen_checks: set[str] = set()
        for _ in range(n_findings):
            check_id = rng.choices(CHECK_IDS, weights=CHECK_WEIGHTS)[0]
            if check_id in seen_checks:
                continue
            seen_checks.add(check_id)
            outcome = "lead" if rng.random() < 0.72 / min(lead_bias, 2.2) + 0.1 else "clear"
            findings.append({"claim_id": claim_id, "check_id": check_id, "outcome": outcome})

        for doc_type in DOC_TYPES:
            evidence.append({
                "claim_id": claim_id,
                "doc_type": doc_type,
                "present": rng.random() < DOC_PRESENT_P[doc_type],
            })

        if rng.random() < 0.32:
            exposure = rng.randint(450_000, 18_000_000)
        else:
            exposure = 0
        verified = 0
        recovered = 0
        if exposure > 0 and status in ("decided", "closed") and rng.random() < 0.62:
            verified = int(exposure * rng.uniform(0.4, 1.0))
            if rng.random() < 0.55:
                recovered = int(verified * rng.uniform(0.3, 0.95))
        cost = rng.randint(12_000, 240_000) if status in ("awaiting_review", "in_investigation") else rng.randint(0, 30_000)
        financials.append({
            "claim_id": claim_id,
            "month": month,
            "exposure_cents": exposure,
            "verified_cents": verified,
            "recovered_cents": recovered,
            "cost_cents": cost,
        })

    return {
        "claims": pd.DataFrame(claims),
        "findings": pd.DataFrame(findings),
        "evidence_items": pd.DataFrame(evidence),
        "financials": pd.DataFrame(financials),
    }


def snapshot_fingerprint(tables: dict[str, pd.DataFrame]) -> str:
    digest = hashlib.sha256()
    for name in sorted(tables):
        digest.update(name.encode())
        digest.update(str(len(tables[name])).encode())
    claims = tables["claims"]
    digest.update(f"{claims['lodged_month'].min()}..{claims['lodged_month'].max()}".encode())
    return digest.hexdigest()[:12]
