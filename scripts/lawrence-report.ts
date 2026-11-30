import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import AdmZip from "adm-zip";
import { LAWRENCE_SCENARIOS } from "../tests/lawrence/scenarios";

const root = path.resolve(".data/lawrence-acceptance");
const read = (name: string) =>
  JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
const run = read("run.json");
const results = LAWRENCE_SCENARIOS.map((scenario) => {
  const result = read(`test-${String(scenario.id).padStart(2, "0")}.json`);
  if (
    result.test_number !== scenario.id ||
    result.success_definition_sha256 !== run.success_definition_sha256
  )
    throw Error(
      "Mixed or incomplete acceptance run. Re-run all fifty scenarios.",
    );
  for (const field of [
    "screenshots",
    "api_payloads",
    "agent_traces",
    "database_checks",
  ]) {
    if (
      !result[field]?.length ||
      result[field].some(
        (file: string) =>
          !fs.existsSync(path.join(root, file)) ||
          fs.statSync(path.join(root, file)).mtimeMs <
            Date.parse(run.started_at),
      )
    )
      throw Error(`Missing or stale ${field} for scenario ${scenario.id}.`);
  }
  if (
    result.status === "pass" &&
    (result.absent_evidence.length ||
      !result.finance_sign_off ||
      !result.bank_reconciliation)
  )
    throw Error("Commercial pass cannot be inferred from a smoke test.");
  return result;
});
const benchmark = read("benchmark.json");
if (Date.parse(benchmark.measured_at) < Date.parse(run.started_at))
  throw Error("Stale benchmark: rerun the 100k API test.");
const counts = { pass: 0, fail: 0, blocked: 0 };
for (const result of results) counts[result.status as keyof typeof counts]++;
const report = {
  ...run,
  completed_at: new Date().toISOString(),
  business_acceptance: "not accepted",
  counts,
  acceptance_answer: "Lawrence would not pay for this yet.",
  scope:
    "Current Arena branch only. Newer origin/main changes were inspected but not merged or certified. Fifty fresh visitor sessions, not fifty self-service onboarding completions. Screenshots + supporting audit probes are not full feature lifecycle proof.",
  benchmark,
  metrics: {
    protected_revenue: 0,
    saved_revenue: 0,
    found_revenue: 0,
    recovered_revenue: 0,
    finance_approved_savings: 0,
    bank_reconciled_recoveries: 0,
    roi: null,
    false_positive_rate: null,
    appeal_overturn_rate: null,
    complaint_rate: null,
    valid_claim_speed_improvement: null,
    ppr_compliance: "not established",
    general_risk_recall: "not established",
    mutation_catch: "not established",
    compliance_sign_off: false,
  },
  results,
};
fs.writeFileSync(
  path.join(root, "results.json"),
  JSON.stringify(report, null, 2),
);
const text = `# Lawrence acceptance report\n\n**Did Lawrence get what he is paying for?**\n\n**Lawrence would not pay for this yet.**\n\n## Verdict\n\n- Complete business scenarios: **${counts.pass} pass, ${counts.fail} fail, ${counts.blocked} blocked**.\n- A passing automation run means the tested behavior/evidence harness worked. It does **not** turn these business verdicts into passes.\n- Scope: current Arena branch, base revision \`${run.revision}\`, working-tree changes at run start: **${run.dirty_worktree}**. Newer main changes are not merged or certified.\n- Success definition SHA-256: \`${run.success_definition_sha256}\`. The user's exact success-definition block is included as success-definition.txt.\n- Every scenario has a screenshot, actual API requests/responses, the actual blocked specialist-chat attempt, deterministic trace, and SQL checks of a supporting six-month synthetic audit fixture. **These are not substitutes for missing feature-specific end-to-end execution.**\n- Each scenario starts in a fresh isolated visitor workspace. Signup, MFA or named Finance approval is not simulated as complete.\n- The requested CLM-2026-00887 is absent. SYN aliases are explicitly different test records.\n\n## Value\n\nProtected **R0**; saved **R0**; found **R0**; recovered **R0**; Finance-approved billable value **R0**; fees **R0**. No real claims were decided and no external messages were sent. ROI, time-to-pay improvement, complaint rates, appeal overturn rates and production false-positive rates are **not established**.\n\nEvery small supporting fixture has R10 unverified numerical exposure, not verified wrong payment. Repeating the fixture across scenarios is not additive value and must not be summed.\n\n## Measured 100k synthetic payment run\n\n- ${benchmark.rows.toLocaleString("en-ZA")} rows; 20 × 5,000-row chunks through local HTTP APIs into SQLite.\n- Ingest: **${(benchmark.ingest_ms / 1000).toFixed(3)} seconds** (target under 600 seconds).\n- Scoring HTTP round trip: **${(benchmark.scoring_http_ms / 1000).toFixed(3)} seconds** (target under 1,800 seconds).\n- Engine scoring: **${benchmark.scoring_engine_ms.toFixed(3)} ms**.\n- Numerical excess-payment plants: **21/21 detected** at Tier 2; **0** innocent claims in Tier 2 in this fixture. No unverified records are assigned Tier 1.\n- This is **not** 90% recall across all requested risk families, and assigning no Tier 1 is not evidence of a useful calibrated Tier 1 detector.\n- Candidate exposure **R300**, not savings. Found/recovered/fees remain **R0**.\n- Full exact chunk bodies, hashes, responses, SQL counts and the same job's screenshot are included. This is a single local synthetic run, not a production capacity guarantee.\n\n## All fifty scenarios\n\n| # | Scenario | Verdict | Missing evidence/capability |\n|---|---|---|---|\n${results.map((row) => `| ${row.test_number} | ${row.test} | ${row.status.toUpperCase()} | ${row.reason.replaceAll("|", "/")} |`).join("\n")}\n\n## Evidence guide\n\n- test-01.json through test-50.json: business verdicts, separately labelled values, innocent explanations, missing evidence and the Lawrence answer.\n- test-XX/: screen.png, api-payloads.json, agent-traces.json and database-checks.json. SQL checks concern the supporting audit fixture, not missing feature state.\n- benchmark/: exact synthetic chunk request bodies, API responses and numerical findings. benchmark-100k.png shows the same persisted job.\n- durable-audit-ui.png: 10,000-row cross-chunk UI workflow after refresh.\n- success-definition.txt, six-month-input.json, run.json and manifest.json: input/provenance checks.\n\n## Remaining release blockers\n\n1. Reconcile current branch with newer main without discarding either side; then rerun the full pack on the integrated revision.\n2. Complete onboarding, tenant/user/MFA/reset/retention, PPR all-documents start/capped pause and requested queue/case workflows.\n3. Complete permitted evidence retrieval and specialist execution. OAuth connection is not an executor. Supply only synthetic authorised test accounts; never put keys in chat or the browser.\n4. Join authoritative verified outcomes, independent approval, Finance sign-off, reversals, statement freeze and bank reconciliation to commercial billing. The pure evaluator is not that integration.\n5. Build and independently validate the remaining retrospective detector families and ground-truth dataset. Do not call gaps, shared attributes or imagery anomalies wrongdoing.\n6. Establish general recall/false-positive metrics, full mutation coverage and actual deployed CI gates. The tracked executable CI still uses Node 22, and earlier GitHub workflow-write restrictions remain a deployment/repository permission issue. Local checks and a proposed workflow are not evidence of CI execution.\n7. Complete dependency licence review for unresolved metadata. The licence gate rejects declared AGPL/BUSL/SSPL/NC; strict mode also rejects unknowns.\n\nLegal references and requested PPR/POPIA interpretations are requirements supplied by the user, not a legal-compliance certification. No production deployment, real provider lookup, live approval or bank settlement is asserted.\n`;
fs.writeFileSync(path.join(root, "REPORT.md"), text);
const files: Array<{ path: string; bytes: number; sha256: string }> = [];
function walk(dir: string) {
  for (const name of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    const stat = fs.statSync(file);
    if (stat.isDirectory()) walk(file);
    else if (name !== "manifest.json")
      files.push({
        path: path.relative(root, file),
        bytes: stat.size,
        sha256: createHash("sha256")
          .update(fs.readFileSync(file))
          .digest("hex"),
      });
  }
}
walk(root);
fs.writeFileSync(
  path.join(root, "manifest.json"),
  JSON.stringify(
    {
      created_at: new Date().toISOString(),
      files,
      note: "Local integrity manifest, not an issuer signature or WORM guarantee.",
    },
    null,
    2,
  ),
);
const zip = new AdmZip();
zip.addLocalFolder(root);
zip.writeZip(".data/lawrence-evidence.zip");
console.log(
  JSON.stringify(
    {
      counts,
      report: path.join(root, "REPORT.md"),
      bundle: ".data/lawrence-evidence.zip",
      acceptance: report.acceptance_answer,
    },
    null,
    2,
  ),
);
// Use --require-acceptance for release sign-off: known gaps must exit non-zero.
if (
  process.argv.includes("--require-acceptance") &&
  (counts.fail || counts.blocked)
)
  process.exitCode = 1;
