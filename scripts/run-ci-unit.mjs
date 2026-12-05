#!/usr/bin/env node
// Reporter-only CI wrapper. Same npm-test file set/order, no assertion, mode,
// concurrency, skip, runtime/provider environment or release-policy overrides.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseTapTotals, checkStatus } from './run-test-baseline.mjs';

export function ciUnitArguments(root = process.cwd()) {
  const script = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.test;
  if (!script.startsWith('tsx --test ')) throw Error('Review changed npm test command before CI enumeration.');
  const patterns = script.slice('tsx --test '.length).trim().split(/\s+/);
  if (!patterns.length || patterns.some(p => !/^(src|server|tests)\/[A-Za-z0-9_./*-]+\.(test|spec)\.ts$/.test(p) || p.split('/').includes('..'))) throw Error('Unsupported npm test arguments; review instead of silently dropping a suite.');
  const files = patterns.flatMap(p => {
    const matches = [...fs.globSync(p, { cwd: root })].sort();
    if (!matches.length) throw Error(`No files matched ${p}`);
    return matches;
  });
  if (new Set(files).size !== files.length) throw Error('Overlapping test globs need explicit review.');
  return ['node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap', ...files];
}

const cleanTitle = text => text.replace(/\u001b\[[0-9;]*m/g, '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 500);
export function tapFailures(text, root = process.cwd()) {
  const failures = []; let pending;
  for (const line of text.split(/\r?\n/)) {
    const failed = line.match(/^\s*not ok \d+ - (.*)$/);
    if (failed) {
      pending = undefined;
      if (/ # (?:SKIP|TODO)(?:\s|$)/.test(failed[1])) continue;
      pending = { name: cleanTitle(failed[1]) }; failures.push(pending);
    } else if (pending) {
      const location = line.match(/^\s*location: ['"]?(.+?):(\d+):(\d+)['"]?\s*$/);
      if (location && !pending.file) {
        const relative = path.relative(root, path.resolve(root, location[1]));
        if (/^(src|server|tests)\/[A-Za-z0-9_./-]+\.(test|spec)\.ts$/.test(relative) && !relative.split('/').includes('..')) {
          pending.file = relative; pending.line = Number(location[2]);
        }
      }
      if (/^\s*\.\.\.\s*$/.test(line)) pending = undefined;
    }
  }
  return failures;
}

const escapeMessage = value => String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
export function annotation(failure) {
  const where = failure.file && /^(src|server|tests)\/[A-Za-z0-9_./-]+\.(test|spec)\.ts$/.test(failure.file)
    && !failure.file.split('/').includes('..') && Number.isSafeInteger(failure.line) && failure.line > 0
    ? `file=${failure.file},line=${failure.line},` : '';
  return `::error ${where}title=Unit test failed::${escapeMessage(cleanTitle(failure.name))}`;
}

export function ciUnitExit(childExit, totals) {
  if (Number.isInteger(childExit) && childExit !== 0) return childExit;
  if (childExit !== 0 || checkStatus('unit', 0, totals) === 'FAIL') return 1;
  return 0; // Existing skip/TODO still reported as PARTIAL, not release acceptance.
}

/** @param {{ root?: string, outDir?: string, args?: string[], env?: NodeJS.ProcessEnv, output?: { write: (chunk: string | Uint8Array) => unknown } }} [options] */
export async function runCiUnit({ root = process.cwd(), outDir = path.join(root, '.cache/ci-unit'), args = ciUnitArguments(root), env = process.env, output = process.stdout } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const logFile = path.join(outDir, 'unit.tap');
  const log = fs.createWriteStream(logFile);
  let logFailed = false; log.on('error', () => { logFailed = true; });
  const token = randomUUID();
  // Test titles/console output are untrusted: disable workflow-command execution
  // while streaming. The token is not passed to the child.
  output.write(`::stop-commands::${token}\n`);
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let captured = ''; let captureTruncated = false;
  const record = chunk => {
    log.write(chunk); output.write(chunk);
    // Full output streams to disk. Bounded in-memory annotation parsing fails
    // closed if the final summary cannot be established from a huge log.
    if (!captureTruncated) {
      captured += chunk.toString();
      if (captured.length > 32 * 1024 * 1024) { captureTruncated = true; captured = ''; }
    }
  };
  child.stdout.on('data', record); child.stderr.on('data', record);
  child.on('error', () => record(Buffer.from('\nCI unit child could not start.\n')));
  const result = await new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  await new Promise(resolve => log.end(resolve));
  output.write(`\n::${token}::\n`);
  const totals = captureTruncated ? null : parseTapTotals(captured);
  const failed = captureTruncated ? [] : tapFailures(captured, root);
  const exitCode = logFailed ? 1 : ciUnitExit(result.code, totals);
  const summary = {
    schema_version: 1, command: [process.execPath, ...args], tested_commit_sha: /^[0-9a-f]{40}$/.test(env.GITHUB_SHA || '') ? env.GITHUB_SHA : null,
    child_exit_code: result.code, signal: result.signal, exit_code: exitCode,
    status: exitCode ? 'FAIL' : checkStatus('unit', 0, totals), totals, failures: failed, annotation_count: Math.min(failed.length, 50),
    capture_truncated: captureTruncated, log_failed: logFailed, log: 'unit.tap', release_approval: false,
  };
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  for (const failure of failed.slice(0, 50)) output.write(annotation(failure) + '\n');
  if (exitCode && !failed.length) output.write('::error title=Unit runner failed::Child execution failed or valid nonzero test totals were unavailable. Inspect the unit artifact.\n');
  if (summary.status === 'PARTIAL') output.write('::warning title=Unit tests partial::Existing skips or TODOs remain; this is not release approval.\n');
  output.write(`CI unit result: ${summary.status}; exit ${exitCode}; ${totals ? JSON.stringify(totals) : 'totals unavailable'}\n`);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = (await runCiUnit()).exit_code; }
  catch { console.error('::error title=Unit runner infrastructure error::CI unit diagnostics failed. No pass is recorded.'); process.exitCode = 1; }
}
