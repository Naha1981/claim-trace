import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCommercialOutcome,
  commercialStatement,
  type CommercialOutcome,
} from "./lawrenceCommercial";
import { lintOutboundMessage } from "./lint";

const record = (
  change: Partial<CommercialOutcome> = {},
): CommercialOutcome => ({
  benefit_id: "SYN-BENEFIT",
  claim_id: "SYN-CLAIM",
  kind: "saved",
  attribution: "A",
  gross_cents: 100000,
  creditable_cents: 100000,
  existing_control: false,
  false_positive: false,
  reversed: false,
  verified: true,
  evidence_ids: ["SYN-EVIDENCE"],
  audit_references: ["SYN-AUDIT"],
  human_approval_id: "SYN-REVIEW",
  finance_approval_id: "SYN-FINANCE",
  bank_reconciliation_id: null,
  appeal_route: "/needs-ok",
  ...change,
});

test("Lawrence rates use exact cents and never stack fee types", () => {
  for (const [kind, attribution, bank, expected] of [
    ["saved", "A", null, 15000],
    ["saved", "B", null, 7500],
    ["saved", "C", null, 0],
    ["saved", "D", null, 0],
    ["found", "A", null, 10000],
    ["future_prevention", "A", null, 5000],
    ["recovered", "A", "SYN-BANK", 20000],
    ["protected", "A", null, 0],
    ["flagged", "A", null, 0],
    ["cleared", "A", null, 0],
  ] as const) {
    assert.equal(
      evaluateCommercialOutcome(
        record({ kind, attribution, bank_reconciliation_id: bank }),
      ).fee_cents,
      expected,
    );
  }
  assert.equal(
    evaluateCommercialOutcome(
      record({ creditable_cents: 10001, attribution: "B" }),
    ).fee_cents,
    750,
  );
  assert.throws(
    () => commercialStatement([record(), record({ kind: "found" })], 100),
    /Duplicate economic benefit/,
  );
});
test("every missing commercial authority or disqualifier closes the fee gate", () => {
  const mutations: Array<Partial<CommercialOutcome>> = [
    { verified: false },
    { evidence_ids: [] },
    { audit_references: [] },
    { human_approval_id: null },
    { finance_approval_id: null },
    { appeal_route: null },
    { existing_control: true },
    { false_positive: true },
    { reversed: true },
    { kind: "recovered", bank_reconciliation_id: null },
    { claim_id: "" },
    { benefit_id: "" },
  ];
  for (const mutation of mutations) {
    const output = evaluateCommercialOutcome(record(mutation));
    assert.equal(output.eligible, false, JSON.stringify(mutation));
    assert.equal(output.fee_cents, 0);
    assert.equal(output.confirmed_value_cents, 0);
    assert(output.reasons.length);
  }
});
test("commercial input rejects unsafe money; ROI is unavailable without a denominator", () => {
  for (const value of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() =>
      evaluateCommercialOutcome(record({ gross_cents: value })),
    );
  assert.throws(() =>
    evaluateCommercialOutcome(record({ creditable_cents: 100001 })),
  );
  assert.equal(commercialStatement([record()], 0).roi, null);
  assert.equal(commercialStatement([record()], 10000).roi, 10);
});
test("outbound drafts reject every banned accusation including plural variants", () => {
  for (const word of [
    "fraudster",
    "criminal",
    "guilty",
    "scammer",
    "thief",
    "cheat",
    "liar",
    "thieves",
    "liars",
    "fraudsters",
  ])
    assert.equal(lintOutboundMessage(`The person is a ${word}.`).ok, false);
  assert.equal(
    lintOutboundMessage(
      "Please supply the original document. No decision has been made.",
    ).ok,
    true,
  );
});
