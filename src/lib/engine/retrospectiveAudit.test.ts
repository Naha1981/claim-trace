import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  analyseRetrospective,
  makeAuditPayments,
  validateAuditPayment,
  validIsoDate,
} from "./retrospectiveAudit";

test("100k synthetic records score without quadratic scans; only excess is candidate exposure", () => {
  const start = performance.now();
  const rows = makeAuditPayments(100000);
  rows[99999] = { ...rows[99999], claim_id: rows[0].claim_id };
  const result = analyseRetrospective(rows);
  assert.equal(result.summary.claims_reviewed, 99999);
  assert.equal(result.summary.candidate_exposure_cents, 10000);
  assert.equal(result.summary.class_a_candidates, 1);
  assert.equal(result.summary.found_cents, 0);
  assert.equal(result.summary.recovered_cents, 0);
  assert.equal(result.summary.fee_cents, 0);
  assert(
    performance.now() - start < 30000,
    "Local in-memory scoring must finish below 30s; this is not an end-to-end ingest benchmark.",
  );
});
test("supported planted numerical anomalies surface at Tier 2; innocent separate policies stay out of Tier 1/2", () => {
  const rows = makeAuditPayments(200);
  for (let i = 0; i < 20; i++) rows[i].paid_cents = 11000;
  rows[40].insured_id = rows[41].insured_id; // genuine separate policies, each paid correctly
  rows[42].bank_alias = rows[43].bank_alias = "SYN-FAMILY";
  const output = analyseRetrospective(rows);
  const tier2 = new Set(
    output.findings
      .filter((row) => row.tier === 2)
      .flatMap((row) => row.payment_ids),
  );
  assert.equal(tier2.size, 20);
  for (let i = 0; i < 20; i++) assert(tier2.has(rows[i].payment_id));
  for (const row of rows.slice(20))
    assert.equal(tier2.has(row.payment_id), false);
  assert(
    output.findings.every(
      (row) =>
        row.innocent_explanation &&
        row.resolution &&
        row.appeal_route &&
        row.evidence_class &&
        row.human_action_required,
    ),
  );
  // This measures 20 numerical plants only, NOT general document/conduct/identity detection recall.
});
test("existing controls, corrected imports and legitimate instalments do not create billable value", () => {
  const rows = makeAuditPayments(2);
  rows[1].claim_id = rows[0].claim_id;
  rows[0].approved_cents = rows[1].approved_cents = 20000;
  assert.equal(analyseRetrospective(rows).summary.candidate_exposure_cents, 0);
  rows[1].paid_cents = 20000;
  rows[0].existing_control = true;
  const result = analyseRetrospective(rows);
  assert.equal(result.summary.class_a_candidates, 0);
  assert.equal(result.summary.fee_cents, 0);
  assert(result.findings[0].existing_control);
  rows[1].payment_id = rows[0].payment_id;
  assert.throws(() => analyseRetrospective(rows), /import duplicate/);
});
test("audit boundary rejects real identifiers, unknown control status, invalid money and dates", () => {
  const row = makeAuditPayments(1)[0];
  assert(validIsoDate("2026-06-15"));
  for (const date of ["2026-02-30", "2026-99-99", "", "2026-06-31"])
    assert.equal(validIsoDate(date), false);
  for (const change of [
    { bank_alias: "1234567890" },
    { bank_alias: "SYN-0821234567" },
    { insured_id: "SYN-9001015009087" },
    { claim_id: "CLM-REAL" },
    { existing_control: undefined },
    { paid_cents: 0.1 },
    { paid_cents: -1 },
    { payment_date: "2026-05-31" },
  ])
    assert.throws(() =>
      validateAuditPayment({ ...row, ...change }, "2026-06-01", "2026-11-30"),
    );
  assert.equal(
    "arbitrary" in
      validateAuditPayment(
        { ...row, arbitrary: "not retained" },
        "2026-06-01",
        "2026-11-30",
      ),
    false,
  );
});
