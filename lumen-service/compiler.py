"""Deterministic question -> analytical SQL compiler for the Workbench pilot.

No external model is called (by design: the brief forbids automatic external
inference and silent fallbacks). Supported question forms compile to real SQL
that Lumen's DuckDBSource executes against the approved synthetic snapshot.
Anything outside the supported forms returns an honest "unsupported" result
with the supported list — never a fabricated answer.

SQL is built only from templates with enum/integer parameters parsed from the
question. User text is never interpolated into SQL.
"""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass
class CompiledQuery:
    intent: str
    sql: str
    title: str
    chart_type: str  # bar | line | table
    explanation_level: str
    explanation: str


PROMPT_LIBRARY = [
    ("Banking intelligence", [
        "Which banking references are shared across different insured persons?",
        "Are any banking patterns repeated across unrelated insured persons?",
    ]),
    ("Provider intelligence", [
        "Which providers appear most frequently in review leads?",
        "Which providers have the highest concentration of review leads?",
    ]),
    ("Claims intelligence", [
        "Compare the number of Red and Amber claims over the past six months.",
        "Which claims have multiple independent review leads?",
        "How is the claims distribution changing over time?",
    ]),
    ("Document intelligence", [
        "What are the most common qualification checks producing findings?",
        "Which document types are most frequently missing?",
        "Which claims have incomplete supporting documentation?",
    ]),
    ("Historical intelligence", [
        "What patterns appear in the selected six-month cohort?",
        "Show claims with policy inception and death dates close to the waiting-period boundary.",
    ]),
    ("Financial intelligence", [
        "What potential exposure has been identified?",
        "What value has Finance verified?",
        "What cash has actually been recovered?",
    ]),
    ("Operational intelligence", [
        "What is awaiting human review?",
        "How many claims are awaiting human review?",
    ]),
]


def _cohort_clause(question: str) -> tuple[str, bool]:
    """'last six months' / '6 months' -> WHERE on lodged_month (computed in app layer)."""
    q = question.lower()
    if "six month" in q or "6 month" in q or "last six" in q:
        return "", True
    return "", False


def _month_add(month: str, delta: int) -> str:
    y, m = int(month[:4]), int(month[5:7])
    total = (y * 12 + (m - 1)) + delta
    return f"{total // 12:04d}-{total % 12 + 1:02d}"


def compile_question(question: str, max_month: str) -> CompiledQuery | None:
    q = question.lower()
    _, six_months = _cohort_clause(question)
    cohort = ""
    if six_months:
        start = _month_add(max_month, -5)
        cohort = f"WHERE lodged_month >= '{start}'"

    # --- Banking patterns (worked example) ---
    if "bank" in q:
        sql = f"""
SELECT bank_token AS banking_reference,
       COUNT(*) AS claims,
       COUNT(DISTINCT insured_token) AS insured_persons,
       MIN(lodged_month) AS first_seen_month,
       MAX(lodged_month) AS last_seen_month,
       ARRAY_AGG(claim_id) AS claim_refs
FROM claims
{cohort}
GROUP BY bank_token
HAVING COUNT(DISTINCT insured_token) > 1
ORDER BY claims DESC, insured_persons DESC
LIMIT 50""".strip()
        return CompiledQuery(
            intent="banking_patterns",
            sql=sql,
            title="Banking references shared across different insured persons",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "These pseudonymous banking references appear on claims belonging to more than one insured "
                "person in the selected cohort. A shared reference is an investigative lead, not proof of "
                "misconduct: family members share accounts, and parlours or agents sometimes use standard "
                "bank details. Group the related claims in the Relationship Map before drawing conclusions."
            ),
        )

    # --- Phone patterns ---
    if "phone" in q or "telephone" in q:
        sql = f"""
SELECT phone_token AS phone_reference,
       COUNT(*) AS claims,
       COUNT(DISTINCT insured_token) AS insured_persons,
       ARRAY_AGG(claim_id) AS claim_refs
FROM claims
{cohort}
GROUP BY phone_token
HAVING COUNT(DISTINCT insured_token) > 1
ORDER BY claims DESC
LIMIT 50""".strip()
        return CompiledQuery(
            intent="phone_patterns",
            sql=sql,
            title="Phone references shared across different insured persons",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "These pseudonymous phone references appear across multiple insured persons. People borrow "
                "phones after a loss and relatives help with calls, so treat this as a lead to verify through "
                "a safe call-back channel, never as a finding of wrongdoing."
            ),
        )

    # --- Financial measures (kept strictly separate, never combined) ---
    if any(w in q for w in ["exposure", "verified", "recovered", "saved", "cash", "financial", "cost"]):
        sql = """
SELECT month,
       SUM(exposure_cents) AS potential_exposure_cents,
       SUM(verified_cents) AS finance_verified_cents,
       SUM(recovered_cents) AS recovered_cash_cents,
       SUM(cost_cents) AS investigation_cost_cents
FROM financials
GROUP BY month
ORDER BY month""".strip()
        return CompiledQuery(
            intent="financial_measures",
            sql=sql,
            title="Financial outcomes by month (measures kept separate)",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Potential exposure, Finance-verified savings, recovered cash and investigation costs are "
                "shown as separate measures and are never combined into one figure. Amounts come from the "
                "financial records in this snapshot (synthetic); in production they reconcile to "
                "ClaimTrace's authoritative ledgers in integer cents."
            ),
        )

    # --- Waiting-period boundary ---
    if "waiting" in q:
        sql = """
SELECT claim_id, provider_id, product_class, rag, waiting_days, inception_date, death_date
FROM claims
WHERE waiting_days BETWEEN 80 AND 100
ORDER BY waiting_days, claim_id
LIMIT 100""".strip()
        return CompiledQuery(
            intent="waiting_boundary",
            sql=sql,
            title="Claims close to the waiting-period boundary (80-100 days)",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "These claims have death 80-100 days after policy inception, close to a typical 90-day "
                "waiting-period boundary. Proximity to the boundary is a review prompt only; the policy "
                "wording and inception record decide."
            ),
        )

    # --- Provider concentration ---
    if "provider" in q or "parlour" in q:
        sql = """
SELECT c.provider_id AS provider,
       COUNT(*) AS review_leads,
       COUNT(DISTINCT c.claim_id) AS claims_affected
FROM findings f
JOIN claims c ON c.claim_id = f.claim_id
WHERE f.outcome = 'lead'
GROUP BY c.provider_id
ORDER BY review_leads DESC
LIMIT 20""".strip()
        return CompiledQuery(
            intent="provider_concentration",
            sql=sql,
            title="Providers by review-lead concentration",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Review leads are counted from the qualification-check findings in this snapshot. A high "
                "count means more claims from this provider raised review prompts — it does not mean the "
                "provider did anything wrong; volume and book mix matter."
            ),
        )

    # --- Missing evidence / incomplete packs ---
    if any(w in q for w in ["missing", "incomplete"]) and any(w in q for w in ["evidence", "document", "bank statement", "pack", "documentation"]):
        if "bank statement" in q:
            sql = """
SELECT doc_type,
       COUNT(*) AS missing_documents,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM evidence_items
WHERE present = FALSE
  AND doc_type = 'Bank statement'
GROUP BY doc_type
ORDER BY missing_documents DESC""".strip()
        else:
            sql = """
SELECT doc_type,
       COUNT(*) AS missing_documents,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM evidence_items
WHERE present = FALSE
GROUP BY doc_type
ORDER BY missing_documents DESC""".strip()
        return CompiledQuery(
            intent="missing_evidence",
            sql=sql,
            title="Missing documents by type",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Counts missing-document rows in the evidence metadata for this snapshot. Missing paperwork "
                "is usually a process issue to chase with the claimant or parlour, not evidence of fraud."
            ),
        )

    # --- Multiple independent leads per claim ---
    if "multiple" in q and "lead" in q:
        sql = """
SELECT lead_count AS independent_lead_checks,
       COUNT(*) AS claims,
       ARRAY_AGG(claim_id ORDER BY claim_id)[:6] AS example_claim_refs
FROM (
  SELECT claim_id, COUNT(DISTINCT check_id) AS lead_count
  FROM findings
  WHERE outcome = 'lead'
  GROUP BY claim_id
  HAVING COUNT(DISTINCT check_id) >= 2
)
GROUP BY lead_count
ORDER BY lead_count DESC""".strip()
        return CompiledQuery(
            intent="multiple_leads",
            sql=sql,
            title="Claims by number of independent review-lead checks",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Claims carrying review leads from at least two different qualification checks. Independent "
                "checks pointing the same way deserve earlier human review; each lead still needs its own "
                "innocent-explanation check."
            ),
        )

    # --- Qualification check frequency ---
    if "qualification check" in q or "most common" in q or ("check" in q and "finding" in q):
        sql = """
SELECT check_id,
       COUNT(*) AS review_leads,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM findings
WHERE outcome = 'lead'
GROUP BY check_id
ORDER BY review_leads DESC""".strip()
        return CompiledQuery(
            intent="check_frequency",
            sql=sql,
            title="Qualification checks producing the most review leads",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Frequency of review leads per qualification check across the snapshot. A busy check usually "
                "points at a documentation pattern worth fixing upstream (e.g. missing bank statements), "
                "not necessarily at fraud."
            ),
        )

    # --- RAG distribution over time / six-month pattern view ---
    if any(w in q for w in ["red and amber", "distribution", "over time", "trend", "patterns appear", "cohort"]) or ("rag" in q or "traffic" in q):
        sql = f"""
SELECT lodged_month AS month,
       SUM(CASE WHEN rag = 'RED' THEN 1 ELSE 0 END) AS red,
       SUM(CASE WHEN rag = 'AMBER' THEN 1 ELSE 0 END) AS amber,
       SUM(CASE WHEN rag = 'GREEN' THEN 1 ELSE 0 END) AS green,
       SUM(CASE WHEN rag = 'GREY' THEN 1 ELSE 0 END) AS grey,
       COUNT(*) AS total_claims
FROM claims
{cohort}
GROUP BY lodged_month
ORDER BY lodged_month""".strip()
        return CompiledQuery(
            intent="rag_trend",
            sql=sql,
            title="Traffic-light distribution by month",
            chart_type="line",
            explanation_level="Confirmed",
            explanation=(
                "Claim counts by traffic-light outcome per lodged month. Grey (not assessed) claims stay "
                "visible as their own category and are never silently excluded."
            ),
        )

    # --- Operational: awaiting review ---
    if "awaiting" in q or "outstanding" in q or "workload" in q:
        sql = """
SELECT status,
       COUNT(*) AS claims,
       SUM(CASE WHEN rag = 'RED' THEN 1 ELSE 0 END) AS red,
       SUM(CASE WHEN rag = 'AMBER' THEN 1 ELSE 0 END) AS amber
FROM claims
GROUP BY status
ORDER BY claims DESC""".strip()
        return CompiledQuery(
            intent="operational_workload",
            sql=sql,
            title="Claims by workflow status",
            chart_type="bar",
            explanation_level="Confirmed",
            explanation=(
                "Live queue shape for this snapshot: how many claims sit in each workflow status, with "
                "Red/Amber exposure inside each. Sample demonstration data — not real productivity figures."
            ),
        )

    return None


def supported_questions() -> list[str]:
    return [q for _, questions in PROMPT_LIBRARY for q in questions]
