#!/usr/bin/env node
// CI gate: fail on any high or critical npm advisory that has not been
// reviewed in docs/delivery/dependency-audit.json. Exceptions name a single
// advisory, so a new advisory on the same package still fails. An exception
// past its review date fails too.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const BLOCKING = new Set(['high', 'critical']);
const reviewed = JSON.parse(fs.readFileSync('docs/delivery/dependency-audit.json', 'utf8'));
const today = new Date().toISOString().slice(0, 10);

let raw;
try {
  raw = execFileSync('npm', ['audit', '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} catch (e) {
  // npm audit exits 1 when it finds anything; the JSON is still on stdout.
  raw = e.stdout;
  if (!raw) { console.error('Audit gate: npm audit gave no report. Check network access to the npm registry.'); process.exit(1); }
}
const report = JSON.parse(raw);
if (report.error) { console.error('Audit gate: npm audit failed:', report.error.summary || report.error.code); process.exit(1); }

const advisories = new Map();
for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of v.via) if (typeof via === 'object' && BLOCKING.has(via.severity)) advisories.set(via.url, { package: name, severity: via.severity, title: via.title });
}

let bad = 0;
for (const [url, a] of advisories) {
  const ex = reviewed.exceptions.find((e) => e.advisory === url);
  if (!ex) { console.error(`Audit gate: ${a.severity} ${a.package}: ${a.title} (${url}) is not reviewed.`); bad++; }
  else if (ex.review_by < today) { console.error(`Audit gate: review of ${a.package} (${url}) expired on ${ex.review_by}.`); bad++; }
}
// Exceptions kept only for the other dependency scanners (trivy, osv-scanner in security.yml) are not npm audit's to retire.
for (const ex of reviewed.exceptions) if (!advisories.has(ex.advisory) && (!ex.scanners || ex.scanners.includes('npm-audit'))) console.log(`Audit gate: exception ${ex.advisory} no longer needed; remove it.`);

const counts = report.metadata?.vulnerabilities ?? {};
if (bad) process.exit(1);
console.log(`Audit gate: clean (${counts.critical ?? 0} critical, ${counts.high ?? 0} high; ${advisories.size} high/critical advisories, all reviewed).`);
