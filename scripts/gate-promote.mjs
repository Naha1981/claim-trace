// Promote gate. Nothing is promoted unless every locked test (docs/LOCKED.json: locked + also_locked) passes on the
// exact build under test. Run it locally (starts the local server) or against a deployed copy with CT_URL.
//   node scripts/gate-promote.mjs                       local build
//   CT_URL=https://host EXPECT_COMMIT=abc12345 node scripts/gate-promote.mjs
// It fails (exit 1) when a locked test is missing, skipped, renamed, duplicated or failing, when any other test in the
// locked spec files fails, or (with EXPECT_COMMIT) when the served bundle does not carry that commit.
// It writes a proof file (default /tmp/claimtrace-gate-proof.json) that names the commit and every locked test result.
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';

const fail = [];
const lock = JSON.parse(fs.readFileSync('docs/LOCKED.json', 'utf8'));
const all = [...lock.locked, ...(lock.also_locked || [])];
const specs = [...new Set(all.map((t) => `tests/e2e/${t.spec}`))];
const commit = execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { encoding: 'utf8' }).trim();
const out = process.env.PROOF_OUT || '/tmp/claimtrace-gate-proof.json';
const jsonOut = '/tmp/claimtrace-gate-results.json';

// 1. The lock list itself must be intact.
const chk = spawnSync('node', ['scripts/check-lock.mjs'], { stdio: 'inherit' });
if (chk.status !== 0) fail.push('lock list check failed (a locked test is missing, renamed or skipped)');

// 2. Served build must carry the expected commit.
let served = null;
if (process.env.CT_URL && process.env.EXPECT_COMMIT) {
  const base = process.env.CT_URL.replace(/\/$/, '');
  try {
    const html = await (await fetch(base + '/')).text();
    const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]))];
    served = false;
    for (const a of assets) {
      const js = await (await fetch(base + a)).text();
      if (js.includes(process.env.EXPECT_COMMIT)) { served = true; break; }
    }
    if (!served) fail.push(`served bundle at ${base} does not carry commit ${process.env.EXPECT_COMMIT}`);
  } catch (e) { fail.push('could not read the served bundle: ' + e.message); }
}

// 3. Run the locked specs and read every result.
try { fs.unlinkSync(jsonOut); } catch { /* none */ }
const run = spawnSync('npx', ['playwright', 'test', '-c', 'playwright.config.ts', ...specs, '--reporter=json'],
  { env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: jsonOut }, stdio: ['ignore', 'ignore', 'inherit'] });
const results = new Map();
let otherFailures = 0;
try {
  const rep = JSON.parse(fs.readFileSync(jsonOut, 'utf8'));
  const walk = (s) => {
    for (const sp of s.specs || []) for (const t of sp.tests || []) {
      const st = t.status; // expected | unexpected | skipped | flaky
      results.set(sp.title, [...(results.get(sp.title) || []), st]);
    }
    for (const c of s.suites || []) walk(c);
  };
  for (const s of rep.suites || []) walk(s);
} catch (e) { fail.push('no readable Playwright result: ' + e.message); }

const rows = [];
for (const t of all) {
  const r = results.get(t.title);
  let status = 'MISSING';
  if (r) status = r.length > 1 ? 'DUPLICATE' : r[0] === 'expected' ? 'PASS' : String(r[0]).toUpperCase();
  rows.push({ name: t.name, spec: t.spec, status });
  if (status !== 'PASS') fail.push(`locked test not passing (${status}): ${t.name}`);
}
for (const [title, r] of results) if (r.some((s) => s === 'unexpected' || s === 'flaky') && !all.find((t) => t.title === title)) otherFailures++;
if (otherFailures) fail.push(`${otherFailures} other test(s) in the locked spec files failed`);
if (run.status !== 0 && !fail.length) fail.push('Playwright exited non-zero');

const proof = { commit, at: new Date().toISOString(), target: process.env.CT_URL || 'local build', served_bundle_has_commit: served, specs, locked_tests: rows.length, passed: rows.filter((r) => r.status === 'PASS').length, ok: fail.length === 0, failures: fail, results: rows };
fs.writeFileSync(out, JSON.stringify(proof, null, 2));
console.log(`GATE ${proof.ok ? 'GREEN' : 'RED'}: ${proof.passed}/${proof.locked_tests} locked tests pass on ${commit} (${proof.target}). Proof: ${out}`);
if (!proof.ok) { for (const f of fail) console.error(' - ' + f); process.exit(1); }
