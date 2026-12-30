/**
 * Deterministic question -> analytical query compiler for the Workbench pilot.
 *
 * Faithful TypeScript port of the retired Python service's compiler.py: the
 * same supported question forms (banking/phone patterns, the four separate
 * financial measures, waiting-period boundary, provider concentration,
 * missing evidence, multiple independent leads, check frequency, traffic-light
 * trend, awaiting-review workload) compile to the same DuckDB-flavoured SQL
 * text (returned in the answer for transparency) and to the same in-process
 * aggregation over the synthetic snapshot. No external model is called, and
 * user text is never interpreted as code — anything outside the supported
 * forms returns an honest "unsupported" result with the supported list.
 */

export interface CompiledQuery {
  intent: string;
  sql: string;
  title: string;
  chartType: string;
  explanationLevel: string;
  explanation: string;
}

export const PROMPT_LIBRARY: Array<{ name: string; questions: string[] }> = [
  {
    name: 'Banking intelligence',
    questions: [
      'Which banking references are shared across different insured persons?',
      'Are any banking patterns repeated across unrelated insured persons?',
    ],
  },
  {
    name: 'Provider intelligence',
    questions: [
      'Which providers appear most frequently in review leads?',
      'Which providers have the highest concentration of review leads?',
    ],
  },
  {
    name: 'Claims intelligence',
    questions: [
      'Compare the number of Red and Amber claims over the past six months.',
      'Which claims have multiple independent review leads?',
      'How is the claims distribution changing over time?',
    ],
  },
  {
    name: 'Document intelligence',
    questions: [
      'What are the most common qualification checks producing findings?',
      'Which document types are most frequently missing?',
      'Which claims have incomplete supporting documentation?',
    ],
  },
  {
    name: 'Historical intelligence',
    questions: [
      'What patterns appear in the selected six-month cohort?',
      'Show claims with policy inception and death dates close to the waiting-period boundary.',
    ],
  },
  {
    name: 'Financial intelligence',
    questions: [
      'What potential exposure has been identified?',
      'What value has Finance verified?',
      'What cash has actually been recovered?',
    ],
  },
  {
    name: 'Operational intelligence',
    questions: [
      'What is awaiting human review?',
      'How many claims are awaiting human review?',
    ],
  },
];

function monthAdd(month: string, delta: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const total = y * 12 + (m - 1) + delta;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function compileQuestion(question: string, maxMonth: string): CompiledQuery | null {
  const q = question.toLowerCase();
  const sixMonths = q.includes('six month') || q.includes('6 month') || q.includes('last six');
  const cohort = sixMonths ? `WHERE lodged_month >= '${monthAdd(maxMonth, -5)}'` : '';

  // Intent order note: the missing-evidence check runs before the generic 'bank'
  // substring test so a 'missing bank statement' question is not misread as a
  // banking-pattern question. Library banking questions contain neither
  // 'missing' nor 'incomplete', so their routing is unchanged.
  // --- Missing evidence / incomplete packs ---
  if (['missing', 'incomplete'].some((w) => q.includes(w))
    && ['evidence', 'document', 'bank statement', 'pack', 'documentation'].some((w) => q.includes(w))) {
    const onlyBankStatement = q.includes('bank statement');
    const sql = onlyBankStatement
      ? `SELECT doc_type,
       COUNT(*) AS missing_documents,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM evidence_items
WHERE present = FALSE
  AND doc_type = 'Bank statement'
GROUP BY doc_type
ORDER BY missing_documents DESC`
      : `SELECT doc_type,
       COUNT(*) AS missing_documents,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM evidence_items
WHERE present = FALSE
GROUP BY doc_type
ORDER BY missing_documents DESC`;
    return {
      intent: 'missing_evidence',
      sql,
      title: 'Missing documents by type',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Counts missing-document rows in the evidence metadata for this snapshot. Missing paperwork ' +
        'is usually a process issue to chase with the claimant or parlour, not evidence of fraud.',
    };
  }

  // --- Banking patterns (worked example) ---
  if (q.includes('bank')) {
    const sql = `SELECT bank_token AS banking_reference,
       COUNT(*) AS claims,
       COUNT(DISTINCT insured_token) AS insured_persons,
       MIN(lodged_month) AS first_seen_month,
       MAX(lodged_month) AS last_seen_month,
       ARRAY_AGG(claim_id) AS claim_refs
FROM claims
${cohort}
GROUP BY bank_token
HAVING COUNT(DISTINCT insured_token) > 1
ORDER BY claims DESC, insured_persons DESC
LIMIT 50`;
    return {
      intent: 'banking_patterns',
      sql,
      title: 'Banking references shared across different insured persons',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'These pseudonymous banking references appear on claims belonging to more than one insured ' +
        'person in the selected cohort. A shared reference is an investigative lead, not proof of ' +
        'misconduct: family members share accounts, and parlours or agents sometimes use standard ' +
        'bank details. Group the related claims in the Relationship Map before drawing conclusions.',
    };
  }

  // --- Phone patterns ---
  if (q.includes('phone') || q.includes('telephone')) {
    const sql = `SELECT phone_token AS phone_reference,
       COUNT(*) AS claims,
       COUNT(DISTINCT insured_token) AS insured_persons,
       ARRAY_AGG(claim_id) AS claim_refs
FROM claims
${cohort}
GROUP BY phone_token
HAVING COUNT(DISTINCT insured_token) > 1
ORDER BY claims DESC
LIMIT 50`;
    return {
      intent: 'phone_patterns',
      sql,
      title: 'Phone references shared across different insured persons',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'These pseudonymous phone references appear across multiple insured persons. People borrow ' +
        'phones after a loss and relatives help with calls, so treat this as a lead to verify through ' +
        'a safe call-back channel, never as a finding of wrongdoing.',
    };
  }

  // --- Financial measures (kept strictly separate, never combined) ---
  if (['exposure', 'verified', 'recovered', 'saved', 'cash', 'financial', 'cost'].some((w) => q.includes(w))) {
    const sql = `SELECT month,
       SUM(exposure_cents) AS potential_exposure_cents,
       SUM(verified_cents) AS finance_verified_cents,
       SUM(recovered_cents) AS recovered_cash_cents,
       SUM(cost_cents) AS investigation_cost_cents
FROM financials
GROUP BY month
ORDER BY month`;
    return {
      intent: 'financial_measures',
      sql,
      title: 'Financial outcomes by month (measures kept separate)',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Potential exposure, Finance-verified savings, recovered cash and investigation costs are ' +
        'shown as separate measures and are never combined into one figure. Amounts come from the ' +
        'financial records in this snapshot (synthetic); in production they reconcile to ' +
        "ClaimTrace's authoritative ledgers in integer cents.",
    };
  }

  // Intent order note: the awaiting-review check runs before the waiting-period
  // test because 'awaiting' contains the substring 'waiting' — the Python
  // original misrouted its own Operational-intelligence question
  // ('What is awaiting human review?') to the waiting-period answer.
  // --- Operational: awaiting review ---
  if (q.includes('awaiting') || q.includes('outstanding') || q.includes('workload')) {
    const sql = `SELECT status,
       COUNT(*) AS claims,
       SUM(CASE WHEN rag = 'RED' THEN 1 ELSE 0 END) AS red,
       SUM(CASE WHEN rag = 'AMBER' THEN 1 ELSE 0 END) AS amber
FROM claims
GROUP BY status
ORDER BY claims DESC`;
    return {
      intent: 'operational_workload',
      sql,
      title: 'Claims by workflow status',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Live queue shape for this snapshot: how many claims sit in each workflow status, with ' +
        'Red/Amber exposure inside each. Sample demonstration data — not real productivity figures.',
    };
  }

  // --- Waiting-period boundary ---
  if (q.includes('waiting')) {
    const sql = `SELECT claim_id, provider_id, product_class, rag, waiting_days, inception_date, death_date
FROM claims
WHERE waiting_days BETWEEN 80 AND 100
ORDER BY waiting_days, claim_id
LIMIT 100`;
    return {
      intent: 'waiting_boundary',
      sql,
      title: 'Claims close to the waiting-period boundary (80-100 days)',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'These claims have death 80-100 days after policy inception, close to a typical 90-day ' +
        'waiting-period boundary. Proximity to the boundary is a review prompt only; the policy ' +
        'wording and inception record decide.',
    };
  }

  // --- Provider concentration ---
  if (q.includes('provider') || q.includes('parlour')) {
    const sql = `SELECT c.provider_id AS provider,
       COUNT(*) AS review_leads,
       COUNT(DISTINCT c.claim_id) AS claims_affected
FROM findings f
JOIN claims c ON c.claim_id = f.claim_id
WHERE f.outcome = 'lead'
GROUP BY c.provider_id
ORDER BY review_leads DESC
LIMIT 20`;
    return {
      intent: 'provider_concentration',
      sql,
      title: 'Providers by review-lead concentration',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Review leads are counted from the qualification-check findings in this snapshot. A high ' +
        'count means more claims from this provider raised review prompts — it does not mean the ' +
        'provider did anything wrong; volume and book mix matter.',
    };
  }

  // --- Multiple independent leads per claim ---
  if (q.includes('multiple') && q.includes('lead')) {
    const sql = `SELECT lead_count AS independent_lead_checks,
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
ORDER BY lead_count DESC`;
    return {
      intent: 'multiple_leads',
      sql,
      title: 'Claims by number of independent review-lead checks',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Claims carrying review leads from at least two different qualification checks. Independent ' +
        'checks pointing the same way deserve earlier human review; each lead still needs its own ' +
        'innocent-explanation check.',
    };
  }

  // --- Qualification check frequency ---
  if (q.includes('qualification check') || q.includes('most common') || (q.includes('check') && q.includes('finding'))) {
    const sql = `SELECT check_id,
       COUNT(*) AS review_leads,
       COUNT(DISTINCT claim_id) AS claims_affected
FROM findings
WHERE outcome = 'lead'
GROUP BY check_id
ORDER BY review_leads DESC`;
    return {
      intent: 'check_frequency',
      sql,
      title: 'Qualification checks producing the most review leads',
      chartType: 'bar',
      explanationLevel: 'Confirmed',
      explanation:
        'Frequency of review leads per qualification check across the snapshot. A busy check usually ' +
        'points at a documentation pattern worth fixing upstream (e.g. missing bank statements), ' +
        'not necessarily at fraud.',
    };
  }

  // --- RAG distribution over time / six-month pattern view ---
  if (['red and amber', 'distribution', 'over time', 'trend', 'patterns appear', 'cohort'].some((w) => q.includes(w))
    || q.includes('rag') || q.includes('traffic')) {
    const sql = `SELECT lodged_month AS month,
       SUM(CASE WHEN rag = 'RED' THEN 1 ELSE 0 END) AS red,
       SUM(CASE WHEN rag = 'AMBER' THEN 1 ELSE 0 END) AS amber,
       SUM(CASE WHEN rag = 'GREEN' THEN 1 ELSE 0 END) AS green,
       SUM(CASE WHEN rag = 'GREY' THEN 1 ELSE 0 END) AS grey,
       COUNT(*) AS total_claims
FROM claims
${cohort}
GROUP BY lodged_month
ORDER BY lodged_month`;
    return {
      intent: 'rag_trend',
      sql,
      title: 'Traffic-light distribution by month',
      chartType: 'line',
      explanationLevel: 'Confirmed',
      explanation:
        'Claim counts by traffic-light outcome per lodged month. Grey (not assessed) claims stay ' +
        'visible as their own category and are never silently excluded.',
    };
  }

  return null;
}

export function supportedQuestions(): string[] {
  return PROMPT_LIBRARY.flatMap((group) => group.questions);
}
