import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { inspectLicenses } from "../scripts/lawrence-license-gate.mjs";
import { piiLogFindings } from "../scripts/lawrence-log-gate.mjs";
import { sanitizePopiaText } from "../src/lib/engine/popia";
import { LAWRENCE_SCENARIOS } from "../tests/lawrence/scenarios";

test("Lawrence licence gate rejects AGPL/BUSL and reports unresolved metadata", () => {
  for (const licence of [
    "AGPL-3.0-only",
    "BUSL-1.1",
    "(MIT OR AGPL-3.0)",
    "Business Source License 1.1",
    "SSPL-1.0",
    "CC-BY-NC-4.0",
  ]) {
    const result = inspectLicenses({
      packages: { "node_modules/synthetic-fixture": { license: licence } },
    });
    assert.equal(result.pass, false);
    assert.equal(result.banned.length, 1);
  }
  const result = inspectLicenses(
    { packages: { "node_modules/synthetic-fixture": {} } },
    () => ({}),
  );
  assert.equal(result.unknown.length, 1);
  assert.equal(inspectLicenses({ packages: {} }).pass, false);
});
test("installed locked dependency metadata has no declared banned licences; unknown is not silently certified", () => {
  const result = inspectLicenses(
    JSON.parse(fs.readFileSync("package-lock.json", "utf8")),
  );
  assert(result.scanned > 500);
  assert.deepEqual(result.banned, []);
});
test("operational log gate catches planted PII and does not echo sensitive matches", () => {
  const text =
    "SYNTHETIC FIXTURE " +
    ["9001015009087", "fixture@example.invalid", "+27 82 123 4567"].join(" ");
  const findings = piiLogFindings(text);
  assert.equal(findings.length, 3);
  assert.equal(JSON.stringify(findings).includes("9001015009087"), false);
  assert.deepEqual(piiLogFindings(sanitizePopiaText(text)), []);
});
test("the full fifty-scenario catalogue cannot predeclare commercial success from feature smoke tests", () => {
  assert.equal(LAWRENCE_SCENARIOS.length, 50);
  assert.deepEqual(
    LAWRENCE_SCENARIOS.map((row) => row.id),
    Array.from({ length: 50 }, (_, i) => i + 1),
  );
  assert(
    LAWRENCE_SCENARIOS.every(
      (row) => row.missing && ["fail", "blocked"].includes(row.status),
    ),
  );
  const definition = fs.readFileSync(
    "docs/acceptance/lawrence-success-definition.txt",
    "utf8",
  );
  assert(
    definition.startsWith("SUCCESS FOR LAWRENCE — READ THIS BEFORE TESTING"),
  );
  assert(definition.includes("A flag is not success."));
  assert(
    definition.includes(
      "No recovery may be counted without bank reconciliation.",
    ),
  );
});
