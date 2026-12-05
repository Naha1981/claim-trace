import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ciUnitArguments, tapFailures, annotation, ciUnitExit, runCiUnit } from '../../scripts/run-ci-unit.mjs';
import { unitFiles } from '../../scripts/run-test-baseline.mjs';

const totals = { tests: 1, pass: 1, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
const tap = (pass: number, fail: number, skip = 0) => `1..1\n# tests 1\n# pass ${pass}\n# fail ${fail}\n# cancelled 0\n# skipped ${skip}\n# todo 0\n`;

test('CI enumeration preserves every npm test suite and rejects changed/dynamic/unmatched patterns', () => {
  const args = ciUnitArguments(); assert.deepEqual([...args.slice(3)].sort(), unitFiles()); assert.deepEqual(args.slice(0, 3), ['node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap']);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ci-command-'));
  try { for (const script of ['node other.js', 'tsx --test server/*.test.ts; echo ignored', 'tsx --test server/missing.test.ts', 'tsx --test ../outside.test.ts']) {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: script } })); assert.throws(() => ciUnitArguments(root));
  } } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('TAP failure parser captures nested test names and safe source location without raw assertion bodies', () => {
  const parsed = tapFailures("  not ok 2 - SYN assertion\n    ---\n    location: '/repo/server/synthetic.test.ts:12:3'\n    error: 'SYN not included'\n    ...\nnot ok 3 - SYN suite\nnot ok 4 - SYN future # TODO\n", '/repo');
  assert.deepEqual(parsed, [{ name: 'SYN assertion', file: 'server/synthetic.test.ts', line: 12 }, { name: 'SYN suite' }]);
});

test('unsafe or external source locations cannot become annotation properties', () => {
  const parsed = tapFailures("not ok 1 - SYN\n  location: '/elsewhere/outside.test.ts:1:1'\n", '/repo'); assert.deepEqual(parsed, [{ name: 'SYN' }]);
  assert(!annotation({ name: 'SYN', file: 'server/../../escape.test.ts', line: 1 }).includes('file='));
});

test('annotation titles cannot inject a second workflow command or unsafe property', () => {
  const text = annotation({ name: 'SYN 100%\n::error file=unsafe::injected', file: 'server/synthetic.test.ts', line: 8 });
  assert(text.startsWith('::error file=server/synthetic.test.ts,line=8,title=Unit test failed::'));
  assert(!text.includes('\n')); assert(text.includes('100%25')); assert.equal(text.split('\n').length, 1);
});

test('CI exit cannot hide child failures, missing/zero/inconsistent/cancelled test totals', () => {
  assert.equal(ciUnitExit(7, totals), 7); assert.equal(ciUnitExit(null, totals), 1); assert.equal(ciUnitExit(0, null), 1);
  assert.equal(ciUnitExit(0, { ...totals, tests: 0, pass: 0 }), 1); assert.equal(ciUnitExit(0, { ...totals, cancelled: 1 }), 1);
  assert.equal(ciUnitExit(0, { ...totals, fail: 1 }), 1); assert.equal(ciUnitExit(0, totals), 0);
});

test('controlled failed child retains exit7, full TAP, summary and bounded GitHub annotation', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ci-negative-')); let output = '';
  const text = "not ok 1 - SYN deliberate failure\n  ---\n  location: 'server/synthetic.test.ts:9:1'\n  ...\n" + tap(0, 1);
  try {
    const r = await runCiUnit({ root, outDir: root, args: ['-e', `process.stdout.write(${JSON.stringify(text)});process.exitCode=7`], env: { PATH: process.env.PATH }, output: { write: (s: string | Uint8Array) => { output += typeof s === 'string' ? s : Buffer.from(s).toString(); return true; } } });
    assert.equal(r.exit_code, 7); assert.equal(r.status, 'FAIL'); assert.equal(r.annotation_count, 1); assert.equal(fs.readFileSync(path.join(root, 'unit.tap'), 'utf8'), text);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'summary.json'), 'utf8')).release_approval, false);
    assert(output.indexOf('::stop-commands::') < output.indexOf('not ok')); assert(output.includes('::error file=server/synthetic.test.ts,line=9,title=Unit test failed::SYN deliberate failure'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('zero-exit skipped fixture remains PARTIAL and explicitly not release approval', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ci-partial-')); let output = '';
  try {
    const r = await runCiUnit({ root, outDir: root, args: ['-e', `process.stdout.write(${JSON.stringify(tap(0, 0, 1))})`], env: { PATH: process.env.PATH }, output: { write: (s: string | Uint8Array) => { output += typeof s === 'string' ? s : Buffer.from(s).toString(); return true; } } });
    assert.equal(r.exit_code, 0); assert.equal(r.status, 'PARTIAL'); assert.equal(r.release_approval, false); assert(output.includes('::warning title=Unit tests partial::'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CI preserves the unit gate and attempts diagnostic artifact retention after failure without continue-on-error', () => {
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  const block = ci.slice(ci.indexOf('- name: Unit, integration')).split(/\n      - /)[0]; assert(block.includes('node scripts/run-ci-unit.mjs')); assert(!block.includes('continue-on-error'));
  assert(ci.includes('.cache/ci-unit/')); assert(ci.includes("!cancelled() && steps.dependencies.outcome == 'success'"));
});
