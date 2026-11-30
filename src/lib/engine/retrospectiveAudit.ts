import { sanitizePopiaText } from "./popia";

export interface AuditPayment {
  payment_id: string;
  claim_id: string;
  policy_id: string;
  insured_id: string;
  payment_date: string;
  paid_cents: number;
  approved_cents: number;
  existing_control: boolean;
  document_sha256?: string;
  bank_alias?: string;
  household_alias?: string;
}
export interface AuditLead {
  rule: string;
  payment_ids: string[];
  claim_ids: string[];
  tier: 2 | 3;
  candidate_class: "A" | "C";
  candidate_cents: number;
  existing_control: boolean;
  evidence_class: "Supplied synthetic payment records";
  innocent_explanation: string;
  resolution: string;
  human_action_required: true;
  appeal_route: "/needs-ok";
}
export function validIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
export function validateAuditPayment(
  input: unknown,
  start: string,
  end: string,
): AuditPayment {
  const row = input as AuditPayment;
  if (!row || typeof row !== "object") throw Error("Payment record required.");
  for (const key of [
    "payment_id",
    "claim_id",
    "policy_id",
    "insured_id",
  ] as const) {
    if (
      typeof row[key] !== "string" ||
      sanitizePopiaText(row[key]) !== row[key] ||
      !/^SYN-[A-Za-z0-9_-]{1,100}$/.test(row[key])
    )
      throw Error("Synthetic aliases required for all identifiers.");
  }
  if (
    !validIsoDate(row.payment_date) ||
    row.payment_date < start ||
    row.payment_date > end
  )
    throw Error("Payment must fall inside the selected audit period.");
  for (const key of ["paid_cents", "approved_cents"] as const) {
    if (
      !Number.isSafeInteger(row[key]) ||
      row[key] < 0 ||
      row[key] > 100_000_000_000
    )
      throw Error("Invalid payment cents.");
  }
  if (typeof row.existing_control !== "boolean")
    throw Error("Existing-control status must be explicit.");
  for (const key of ["bank_alias", "household_alias"] as const) {
    if (
      row[key] !== undefined &&
      (typeof row[key] !== "string" ||
        sanitizePopiaText(row[key]!) !== row[key] ||
        !/^SYN-[A-Za-z0-9_-]{1,100}$/.test(row[key]!))
    )
      throw Error("Use synthetic aliases, not personal bank or address data.");
  }
  if (
    row.document_sha256 !== undefined &&
    !/^[a-f0-9]{64}$/.test(row.document_sha256)
  )
    throw Error("Invalid document SHA-256.");
  const canonical: AuditPayment = {
    payment_id: row.payment_id,
    claim_id: row.claim_id,
    policy_id: row.policy_id,
    insured_id: row.insured_id,
    payment_date: row.payment_date,
    paid_cents: row.paid_cents,
    approved_cents: row.approved_cents,
    existing_control: row.existing_control,
  };
  for (const key of [
    "document_sha256",
    "bank_alias",
    "household_alias",
  ] as const)
    if (row[key] !== undefined) canonical[key] = row[key];
  return canonical;
}
/** Index the entire job, not each chunk independently: cross-chunk matches survive.
 * This is deterministic record comparison, not an AI or forensic truth finding.
 */
export function analyseRetrospective(rows: AuditPayment[]) {
  const findings: AuditLead[] = [];
  const claims = new Map<string, AuditPayment[]>();
  const documents = new Map<string, AuditPayment[]>();
  const lives = new Map<string, AuditPayment[]>();
  const paymentIds = new Set<string>();
  const exposure = new Map<string, number>();
  const add = (
    rule: string,
    group: AuditPayment[],
    candidate: number,
    innocent: string,
    resolution: string,
    strong = false,
  ) => {
    const existing = group.some((row) => row.existing_control);
    findings.push({
      rule,
      payment_ids: group.map((row) => row.payment_id),
      claim_ids: [...new Set(group.map((row) => row.claim_id))],
      tier: strong ? 2 : 3,
      candidate_class: strong && !existing ? "A" : "C",
      candidate_cents: candidate,
      existing_control: existing,
      evidence_class: "Supplied synthetic payment records",
      innocent_explanation: innocent,
      resolution,
      human_action_required: true,
      appeal_route: "/needs-ok",
    });
  };
  for (const row of rows) {
    if (paymentIds.has(row.payment_id))
      throw Error(
        "Repeated payment ID is an import duplicate; resolve it rather than infer a second bank payment.",
      );
    paymentIds.add(row.payment_id);
    for (const [map, key] of [
      [claims, row.claim_id],
      [documents, row.document_sha256],
      [lives, row.insured_id],
    ] as const) {
      if (!key) continue;
      const group = map.get(key) || [];
      group.push(row);
      map.set(key, group);
    }
  }
  for (const group of claims.values()) {
    const sorted = [...group].sort(
      (a, b) =>
        a.payment_date.localeCompare(b.payment_date) ||
        a.payment_id.localeCompare(b.payment_id),
    );
    const approved = group.reduce(
      (max, row) => Math.max(max, row.approved_cents),
      0,
    );
    let total = 0;
    for (const row of sorted) total += row.paid_cents;
    if (!Number.isSafeInteger(total)) throw Error("Claim total overflow.");
    if (total > approved) {
      const excess = total - approved;
      exposure.set(group[0].claim_id, excess);
      add(
        group.length > 1
          ? "Payments exceed approved claim total"
          : "Payment exceeds approved amount",
        sorted,
        excess,
        "An approval revision, valid separate benefit or export correction can explain this difference.",
        "Compare original approvals, payment-run IDs and bank debits; confirm entitlement and source completeness with an independent reviewer.",
        true,
      );
    }
  }
  for (const group of documents.values()) {
    if (new Set(group.map((row) => row.claim_id)).size > 1)
      add(
        "Document hash shared across claims",
        group,
        0,
        "Shared templates, lawful family records and batch scans can have the same digest.",
        "Compare original document purposes and issuing-source records; a hash match proves sameness only.",
      );
  }
  for (const group of lives.values()) {
    if (new Set(group.map((row) => row.policy_id)).size > 1)
      add(
        "Insured alias appears on multiple policies",
        group,
        0,
        "Multiple life and funeral policies or separate benefits can be legitimate.",
        "Review consent, policy schedules, benefit types and entitlement independently; do not prevent legitimate multiple cover.",
      );
  }
  const candidate = [...exposure.values()].reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(candidate)) throw Error("Exposure overflow.");
  return {
    summary: {
      claims_reviewed: claims.size,
      payment_rows: rows.length,
      candidate_exposure_cents: candidate,
      class_a_candidates: findings.filter((row) => row.candidate_class === "A")
        .length,
      class_b_candidates: 0,
      class_c_candidates: findings.filter((row) => row.candidate_class === "C")
        .length,
      protected_cents: 0,
      saved_cents: 0,
      found_cents: 0,
      recovered_cents: 0,
      fee_cents: 0,
      finance_sign_off: false,
      bank_reconciliation: false,
      human_action_required: true,
    },
    findings,
    limits: [
      "All classifications are provisional candidates, not confirmed attribution or wrongdoing.",
      "No AI, external verification, decision, message, bank reconciliation or ledger booking ran.",
      "Candidate exposure is the excess over supplied approvals once per claim, not a recoverable or Finance-approved number.",
      "No Tier 1 is assigned from unverified input. No global fraud-recall claim is made.",
      "SIM/RICA, registry, medical, imagery, signatures, OCR, staged events, late notice and provider/agent conduct checks are not performed by this engine.",
    ],
  };
}
export function makeAuditPayments(count = 5000): AuditPayment[] {
  if (!Number.isInteger(count) || count < 1 || count > 100000)
    throw Error("Choose 1–100000 synthetic rows.");
  return Array.from({ length: count }, (_, i) => ({
    payment_id: `SYN-PAY-${i}`,
    claim_id: `SYN-CLAIM-${i}`,
    policy_id: `SYN-POL-${i}`,
    insured_id: `SYN-LIFE-${i}`,
    payment_date: `2026-${String(6 + (i % 6)).padStart(2, "0")}-15`,
    paid_cents: 10000,
    approved_cents: 10000,
    existing_control: false,
  }));
}
