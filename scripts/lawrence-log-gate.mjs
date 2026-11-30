import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function piiLogFindings(text) {
  const findings = [];
  for (const [name, pattern] of [
    ["SA identifier", /\b\d{13}\b/g],
    ["email address", /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi],
    [
      "SA phone",
      /(?<!\d)(?:\+27\s?\d{2}|0[6-8]\d)[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g,
    ],
    [
      "bearer token",
      /Bearer\s+[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
    ],
  ]) {
    // Report counts/categories only: never echo the sensitive matching text.
    const count = [...text.matchAll(pattern)].length;
    if (count) findings.push({ category: name, count });
  }
  return findings;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const filenames = process.argv.slice(2);
  if (!filenames.length)
    throw Error(
      "Supply actual operational/test log files; no log is not a passing result.",
    );
  const results = filenames.map((file) => ({
    file,
    findings: piiLogFindings(fs.readFileSync(file, "utf8")),
  }));
  console.log(JSON.stringify(results, null, 2));
  if (results.some((result) => result.findings.length)) process.exitCode = 1;
}
