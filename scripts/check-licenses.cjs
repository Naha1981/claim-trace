#!/usr/bin/env node
// P0-8 CI gate: no AGPL / BUSL (or other non-commercial-hostile) licence
// leakage into production dependencies. Free/open-source dependencies only
// (hard rule 6), and nothing that forbids a paying insurer's commercial use.

const checker = require('license-checker');

const BANNED = /agpl|busl|business source|sspl|commons[\s-]?clause|cc-by-nc|noncommercial|non-commercial/i;

checker.init({ start: process.cwd(), production: true }, (err, packages) => {
  if (err) {
    console.error(`Licence scan failed to run: ${err.message}`);
    process.exit(1);
  }
  const violations = [];
  for (const [pkg, info] of Object.entries(packages)) {
    const lic = String(info.licenses ?? 'UNKNOWN');
    if (BANNED.test(lic)) violations.push(`${pkg}: ${lic}`);
  }
  if (violations.length > 0) {
    console.error('BANNED LICENCES in production dependencies:');
    for (const v of violations) console.error(`  ${v}`);
    process.exit(1);
  }
  console.log(`Licence gate: clean (${Object.keys(packages).length} production packages scanned, no AGPL/BUSL/SSPL/NC).`);
});
