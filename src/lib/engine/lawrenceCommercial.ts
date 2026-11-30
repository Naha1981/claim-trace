/** Pure evaluation of authoritative records, not a route accepting client sign-offs.
 * One economic benefit has one fee basis; rates must never be stacked.
 */
export type CommercialKind =
  | "protected"
  | "saved"
  | "found"
  | "recovered"
  | "future_prevention"
  | "flagged"
  | "cleared";
export interface CommercialOutcome {
  benefit_id: string;
  claim_id: string;
  kind: CommercialKind;
  attribution: "A" | "B" | "C" | "D";
  gross_cents: number;
  creditable_cents: number;
  existing_control: boolean;
  false_positive: boolean;
  reversed: boolean;
  verified: boolean;
  evidence_ids: string[];
  audit_references: string[];
  human_approval_id: string | null;
  finance_approval_id: string | null;
  bank_reconciliation_id: string | null;
  appeal_route: string | null;
}
export function evaluateCommercialOutcome(row: CommercialOutcome) {
  for (const value of [row.gross_cents, row.creditable_cents]) {
    if (!Number.isSafeInteger(value) || value < 0)
      throw Error("Amounts must be non-negative safe integer cents.");
  }
  if (row.creditable_cents > row.gross_cents)
    throw Error("Creditable value cannot exceed gross value.");
  const reasons: string[] = [];
  if (!row.benefit_id || !row.claim_id)
    reasons.push("Missing economic benefit or claim reference.");
  if (!row.verified) reasons.push("Outcome not verified.");
  if (!row.evidence_ids.length || !row.audit_references.length)
    reasons.push("Evidence and audit references required.");
  if (!row.human_approval_id || !row.finance_approval_id)
    reasons.push("Human approval and Finance sign-off required.");
  if (!row.appeal_route) reasons.push("Appeal route required.");
  if (row.existing_control || row.false_positive || row.reversed)
    reasons.push("Existing control, false positive or reversal earns no fee.");
  if (["protected", "flagged", "cleared"].includes(row.kind))
    reasons.push("Protected, flagged and cleared amounts earn no fee.");
  if (["C", "D"].includes(row.attribution))
    reasons.push("Class C and D earn no fee.");
  if (row.kind === "recovered" && !row.bank_reconciliation_id)
    reasons.push(
      "Bank reconciliation required before recovered cash or recovery fee.",
    );
  const rate =
    row.kind === "recovered"
      ? 2000
      : row.kind === "found"
        ? 1000
        : row.kind === "future_prevention"
          ? 500
          : row.kind === "saved"
            ? row.attribution === "A"
              ? 1500
              : row.attribution === "B"
                ? 750
                : 0
            : 0;
  const eligible = reasons.length === 0;
  const fee = eligible
    ? (BigInt(row.creditable_cents) * BigInt(rate) + 5000n) / 10000n
    : 0n;
  if (fee > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("Fee overflow.");
  return {
    eligible,
    rate_basis_points: eligible ? rate : 0,
    fee_cents: Number(fee),
    confirmed_value_cents: eligible ? row.creditable_cents : 0,
    reasons,
  };
}
export function commercialStatement(
  rows: CommercialOutcome[],
  platformCostCents: number,
) {
  if (!Number.isSafeInteger(platformCostCents) || platformCostCents < 0)
    throw Error("Invalid platform cost.");
  const seen = new Set<string>();
  const entries = rows.map((row) => {
    if (seen.has(row.benefit_id))
      throw Error(
        "Duplicate economic benefit: do not stack fees or count value twice.",
      );
    seen.add(row.benefit_id);
    return { benefit_id: row.benefit_id, ...evaluateCommercialOutcome(row) };
  });
  const confirmed = entries.reduce(
    (total, row) => total + BigInt(row.confirmed_value_cents),
    0n,
  );
  const fees = entries.reduce(
    (total, row) => total + BigInt(row.fee_cents),
    0n,
  );
  if (
    confirmed > BigInt(Number.MAX_SAFE_INTEGER) ||
    fees > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw Error("Statement overflow.");
  return {
    entries,
    confirmed_value_cents: Number(confirmed),
    fee_cents: Number(fees),
    roi: platformCostCents > 0 ? Number(confirmed) / platformCostCents : null,
    roi_basis:
      "Confirmed non-overlapping value divided by platform cost; not a cash receipt.",
  };
}
