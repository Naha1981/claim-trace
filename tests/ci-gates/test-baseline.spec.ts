import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineEnvironment, parseTapTotals, checkStatus, unitFiles, testFeatureMap } from '../../scripts/run-test-baseline.mjs';
import fs from 'node:fs';

test('baseline environment discards secrets, remote targets and caller runtime overrides', () => {
  const env = baselineEnvironment('/tmp/synthetic-baseline', { PATH: '/bin', HOME: '/tmp/home', GEMINI_API_KEY: 'not-a-real-key', DATABASE_URL: 'not-a-real-db', CT_URL: 'https://example.invalid', NODE_OPTIONS: '--require=unknown', CLAIMTRACE_DATA_MODE: 'live', FFMPEG_PATH: '/bin/ffmpeg' });
  assert.equal(env.PATH, '/bin');
  for (const key of ['GEMINI_API_KEY', 'DATABASE_URL', 'CT_URL', 'NODE_OPTIONS']) assert.equal(env[key], undefined);
  assert.equal(env.CLAIMTRACE_DATA_MODE, 'synthetic');
  assert.equal(env.CLAIMTRACE_MODEL_MODE, 'rules_only');
  assert.match(env.FFMPEG_PATH, /unavailable-ffmpeg$/);
  assert.equal(env.NAHASHIELD_DATA_DIR, '/tmp/synthetic-baseline/data');
});

test('TAP totals use the final summary, preserve skips, and reject absent totals', () => {
  assert.deepEqual(parseTapTotals('# tests 1\n# pass 1\n# fail 0\n# tests 7\n# pass 5\n# fail 1\n# cancelled 0\n# skipped 1\n# todo 0\n'), { tests: 7, pass: 5, fail: 1, cancelled: 0, skipped: 1, todo: 0 });
  assert.equal(parseTapTotals('no test summary'), null);
});

test('baseline cannot turn failure, skip, missing totals or open rights reviews green', () => {
  const totals = { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  assert.equal(checkStatus('unit', 0, totals), 'PASS');
  assert.equal(checkStatus('unit', 0, { ...totals, pass: 1, skipped: 1 }), 'PARTIAL');
  assert.equal(checkStatus('unit', 0, null), 'FAIL');
  assert.equal(checkStatus('unit', 0, { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 }), 'FAIL');
  assert.equal(checkStatus('unit', 0, { ...totals, pass: -1 }), 'FAIL');
  assert.equal(checkStatus('unit', 1, totals), 'FAIL');
  assert.equal(checkStatus('provenance-strict', 2, null), 'BLOCKED');
  assert.equal(checkStatus('provenance-strict', 1, null), 'FAIL');
});

test('baseline enumerates existing npm test globs without dropping suites', () => {
  const files = unitFiles();
  for (const path of ['server/mediaCheck.test.ts', 'tests/fuzz/cross-claim-fuzz.spec.ts', 'tests/agent/portalAgent.spec.ts', 'tests/ci-gates/test-baseline.spec.ts']) assert(files.includes(path), path);
  assert.equal(new Set(files).size, files.length);
  assert(!files.some((p: string) => p.startsWith('tests/e2e/')));
});

test('CI attempts every diagnostic gate after a successful install and retains browser failure evidence', () => {
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /id: dependencies\s+run: npm ci/);
  for (const name of ['Typecheck', 'ESLint', 'Component helper tests', 'Build', 'Acceptance pack run', 'Playwright e2e']) {
    const block = ci.slice(ci.indexOf('- name: ' + name)).split(/\n      - /)[0];
    assert.match(block, /steps\.dependencies\.outcome == 'success'/, name);
    assert.match(block, /!cancelled\(\)/, name);
    assert.doesNotMatch(block, /continue-on-error/, name);
  }
  // What matters is that the browser failure evidence is still uploaded even when
  // an earlier gate failed, not which major version of the upload action carries
  // it. Pin nothing; prove the evidence step itself: its own cancellation guard,
  // its artifact name and the exact paths that hold the browser report.
  assert.match(ci, /actions\/upload-artifact@v\d+/);
  const evidence = ci.slice(ci.indexOf('- name: Retain synthetic browser failure evidence')).split(/\n      - /)[0];
  assert.match(evidence, /actions\/upload-artifact@v\d+/);
  assert.match(evidence, /!cancelled\(\)/);
  assert.doesNotMatch(evidence, /continue-on-error/);
  assert.match(evidence, /synthetic-browser-report/);
  assert.match(evidence, /docs\/acceptance\/report\/playwright\//);
  assert.match(evidence, /test-results\//);
  assert.match(ci, /src\/components\/\*\.test\.ts/);
});

test('test-to-feature map preserves coverage gaps and all inventoried capabilities', () => {
  const inventory = JSON.parse(fs.readFileSync('docs/delivery/feature-inventory.json', 'utf8'));
  const map = testFeatureMap(inventory);
  assert.equal(map.features.length, 34);
  assert.deepEqual(map.features.find((f: any) => f.id === 'whisper').tests, []);
  assert(map.features.find((f: any) => f.id === 'dashboard-ledger').tests.includes('server/savingsLedger.test.ts'));
  assert(map.unmapped.includes('tests/ci-gates/test-baseline.spec.ts'));
  assert(map.outside_default_commands.includes('src/components/QueueControls.test.ts'));
  assert(map.outside_default_commands.includes('tests/browser/enterprise-workflows.spec.ts'));
});
