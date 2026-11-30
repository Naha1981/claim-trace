import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { piiLogFindings } from "./lawrence-log-gate.mjs";

// Buffer test output until it passes the PII gate: never echo a planted secret
// back into CI logs. Applies to this test command, not all production logging.
const run = spawnSync("npm", ["test"], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  env: process.env,
});
const output = String(run.stdout || "") + String(run.stderr || "");
const findings = piiLogFindings(output);
fs.mkdirSync(".data/ci", { recursive: true });
if (findings.length) {
  const summary = JSON.stringify(
    {
      status: "fail",
      reason: "PII found in test output; raw output withheld.",
      findings,
    },
    null,
    2,
  );
  fs.writeFileSync(".data/ci/unit-tests.log", summary);
  console.error(summary);
  process.exitCode = 1;
} else {
  fs.writeFileSync(".data/ci/unit-tests.log", output);
  process.stdout.write(output);
  if (run.error) console.error("Test runner could not start.");
  process.exitCode = run.error || run.status === null ? 1 : run.status;
}
