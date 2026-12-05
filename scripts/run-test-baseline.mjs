#!/usr/bin/env node
// Synthetic diagnostic baseline only: no browser, media/model or portal execution.
// Exit 2 means a complete capture still has skips/holds. It is never release approval.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** @returns {Record<string, string>} */
export function baselineEnvironment(scratch, source = process.env) {
  const env = {};
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'SystemRoot']) if (source[key]) env[key] = source[key];
  return { ...env, CI: '1', NO_COLOR: '1', CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_MODEL_MODE: 'rules_only',
    CLAIMTRACE_SAMPLE_MODEL_STUB: '1', NAHASHIELD_SCHEDULER: 'off',
    NAHASHIELD_DATA_DIR: path.join(scratch, 'data'),
    FFMPEG_PATH: path.join(scratch, 'unavailable-ffmpeg'),
    MEDIA_CHECK_MODEL_PATH: path.join(scratch, 'unavailable-model.onnx') };
}

export function parseTapTotals(text) {
  const result = {};
  for (const key of ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
    const matches = [...text.matchAll(new RegExp(`^# ${key} (\\d+)\\s*$`, 'gm'))];
    if (!matches.length) return null;
    result[key] = Number(matches.at(-1)[1]);
  }
  return result;
}

export function checkStatus(id, exit, totals) {
  if (id === 'provenance-strict' && exit === 2) return 'BLOCKED';
  if (exit !== 0) return 'FAIL';
  if (['unit', 'components'].includes(id)) {
    if (!totals || !Number.isInteger(totals.tests) || totals.tests <= 0 ||
      Object.values(totals).some(n => !Number.isInteger(n) || n < 0) ||
      totals.fail || totals.cancelled || totals.tests !== totals.pass + totals.skipped + totals.todo) return 'FAIL';
    if (totals.skipped || totals.todo) return 'PARTIAL';
  }
  return 'PASS';
}

export function unitFiles(root = process.cwd()) {
  const script = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.test;
  if (!script.startsWith('tsx --test ') || /[;&|`$]/.test(script)) throw Error('Review changed npm test command before baseline execution');
  const patterns = script.slice('tsx --test '.length).trim().split(/\s+/);
  const files = patterns.flatMap(pattern => {
    const found = [...fs.globSync(pattern, { cwd: root })];
    if (!found.length) throw Error(`No files matched ${pattern}`);
    return found;
  });
  return [...new Set(files)].sort();
}

export function testFeatureMap(inventory, root = process.cwd()) {
  const all = [...fs.globSync(['src/**/*.test.ts', 'server/**/*.test.ts', 'tests/**/*.spec.ts'], { cwd: root })].sort();
  const referenced = new Set(inventory.features.flatMap(f => f.test_files));
  const defaults = new Set([...unitFiles(root), ...fs.globSync('tests/e2e/**/*.spec.ts', { cwd: root })]);
  return {
    meaning: 'Existing file references, not assertions of executed coverage or insurer acceptance. Multiple features can reference the same suite.',
    features: inventory.features.map(f => ({ id: f.id, status: f.status, tests: f.test_files, limitation: f.coverage_note })),
    discovered_files: all,
    unmapped: all.filter(p => !referenced.has(p)),
    outside_default_commands: all.filter(p => !defaults.has(p)),
  };
}

function main() {
  if (Number(process.versions.node.split('.')[0]) !== 24) throw Error('Use project Node 24 (CI pins 24.13.0)');
  if (process.env.CLAIMTRACE_DATA_MODE && process.env.CLAIMTRACE_DATA_MODE !== 'synthetic') throw Error('Refusing non-synthetic caller mode');
  // Existing media test checks this default path, independently of its env override.
  if (fs.existsSync('models/deepfakedet-vit-fp32.onnx')) throw Error('Held model present: do not run model-conditional suite until reviewed');
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--plan')) throw Error('Only --plan is supported; no remote target or arbitrary command');
  const inventory = JSON.parse(fs.readFileSync('docs/delivery/feature-inventory.json', 'utf8'));
  const node = process.execPath;
  const npm = ['npm'];
  const checks = [
    ['typecheck', ...npm, 'run', 'lint'], ['eslint', ...npm, 'run', 'lint:eslint'],
    ['licenses', node, 'scripts/check-licenses.cjs'], ['provenance', node, 'scripts/check-provenance.mjs'],
    ['provenance-strict', node, 'scripts/check-provenance.mjs', '--strict'], ['wording', node, 'scripts/check-wording.cjs'],
    ['unit', node, 'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap', ...unitFiles()],
    ['components', node, 'node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap', ...fs.globSync('src/components/*.test.ts')],
    ['acceptance', ...npm, 'run', 'test:acceptance'], ['build', ...npm, 'run', 'build'],
    ['lock-static', node, 'scripts/check-lock.mjs'],
    ['e2e-collection', node, 'node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'],
  ];
  if (process.argv.includes('--plan')) {
    console.log(JSON.stringify({ checks, map: testFeatureMap(inventory), executes_browser: false, release_approval: false }, null, 2));
    return;
  }
  const output = fs.mkdtempSync(path.resolve('.cache/test-baseline-'));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'claimtrace-synthetic-baseline-'));
  const env = baselineEnvironment(scratch);
  // Ensure npm's children use the same Node, even if the host defaults to Node 22.
  env.PATH = path.dirname(node) + path.delimiter + (env.PATH || '');
  const inputFiles = [...new Set(['scripts/run-test-baseline.mjs', '.github/workflows/ci.yml', 'playwright.config.ts', 'package.json', 'package-lock.json',
    'docs/delivery/feature-inventory.json', 'tests/acceptance/run-acceptance.mts', 'tests/acceptance/packMap.ts',
    ...unitFiles(), ...fs.globSync('src/components/*.test.ts')])].sort();
  const inputHashes = Object.fromEntries(inputFiles.map(file => [file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
  const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0;
  const results = [];
  for (const [id, cmd, ...args] of checks) {
    console.log(`Running ${id}…`);
    const started = Date.now();
    const run = spawnSync(cmd, args, { env, encoding: 'utf8', timeout: 300_000, maxBuffer: 32 * 1024 * 1024 });
    const text = (run.stdout || '') + (run.stderr || '') + (run.error ? '\n' + run.error.message : '');
    const file = id + '.log';
    fs.writeFileSync(path.join(output, file), text);
    const totals = ['unit', 'components'].includes(id) ? parseTapTotals(text) : null;
    if (id === 'acceptance' && fs.existsSync('docs/acceptance/report/summary.json')) {
      fs.copyFileSync('docs/acceptance/report/summary.json', path.join(output, 'acceptance-summary.json'));
    }
    results.push({ id, command: [cmd, ...args], exit_code: run.status, signal: run.signal, duration_ms: Date.now() - started,
      status: checkStatus(id, run.status, totals), totals,
      skip_lines: totals ? text.split('\n').filter(line => /# SKIP\b/.test(line)) : [],
      log: file, log_sha256: createHash('sha256').update(text).digest('hex') });
    console.log(`${id}: ${results.at(-1).status}, exit ${run.status}${totals ? ', ' + JSON.stringify(totals) : ''}`);
  }
  const report = { schema_version: 1, prompt: 4, source_commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    // Host clock can differ from the trusted session date: record, do not silently reconcile.
    host_timestamp: new Date().toISOString(), node: process.versions.node, platform: process.platform, architecture: process.arch,
    worktree_dirty_before_run: dirty, input_sha256: inputHashes,
    source_note: 'HEAD is the parent when capturing uncommitted changes; input hashes pin the runner/tests/configuration, not a certified clean application build.',
    status: 'BLOCKED', clean_native_install_verified: false, release_approval: false,
    environment: 'Allowlisted inherited PATH/HOME/temp only, synthetic/rules-only, fresh temporary data root, unavailable FFmpeg/model paths. Not an OS network sandbox.',
    artifact_directory: output, results,
    not_run: [
      { id: 'normal-clean-native-install', status: 'BLOCKED', task: 'P4-NATIVE', reason: 'Install hooks/native binaries not cleared or reproduced; ignore-scripts install is diagnostic only.' },
      { id: 'e2e-browser-execution', status: 'BLOCKED', task: 'P4-BROWSER', reason: 'Browser/helper binary and inherited portal/model rights unresolved. Collection is not execution.' },
      { id: 'gate-lock-runtime', status: 'BLOCKED', task: 'P4-BROWSER', reason: 'Runs browser suite; only lock source integrity checked.' },
      { id: 'gate-promote', status: 'BLOCKED', task: 'P4-BROWSER', reason: 'Runs browser suite; no served-build proof or promotion.' },
      { id: 'live-maps', status: 'DEFERRED', task: 'P4-MAPS', reason: 'Owner defers maps to final hardening; historical two browser failures remain RED.' },
      { id: 'microphone-owner-signoff', status: 'NOT_RUN', task: 'P4-HUMAN', reason: 'Typed/fake audio cannot replace product-owner voice or explicit acceptance.' },
      { id: 'portal-model-media-runtime', status: 'BLOCKED', task: 'P4-RIGHTS', reason: 'No held portal/browser/native media/model executed or external account used.' },
    ] };
  fs.writeFileSync(path.join(output, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(output, 'test-feature-map.json'), JSON.stringify(testFeatureMap(inventory), null, 2) + '\n');
  console.log(`Baseline evidence: ${output}/summary.json (BLOCKED; no release approval)`);
  process.exitCode = results.some(r => r.status === 'FAIL') ? 1 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { fs.mkdirSync('.cache', { recursive: true }); main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
