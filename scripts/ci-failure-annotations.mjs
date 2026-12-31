#!/usr/bin/env node
// Emit GitHub Actions ::error annotations from a TAP test log (used by the
// PostgreSQL integration steps, whose plain `tsx --test` output is otherwise
// invisible outside the step log). Prints one annotation per failing test
// (name, location, first lines of its error), at most 20. Always exits 0 —
// the test command's own exit code decides the step. Log content is treated
// as untrusted: workflow-command characters are escaped before printing.
import fs from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('usage: ci-failure-annotations.mjs <tap-file>'); process.exit(2); }
const text = fs.readFileSync(file, 'utf8');

const clean = (s) => String(s)
  .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
  .replace(/::/g, ': :').slice(0, 600);

let cur = null;
let shown = 0;
const flush = () => {
  if (!cur || shown >= 20) return;
  const where = cur.file ? `file=${cur.file},line=${cur.line},` : '';
  const detail = [cur.name, ...cur.errorLines.slice(0, 8)].filter(Boolean).join(' — ');
  console.log(`::error ${where}title=PostgreSQL test failed::${clean(detail)}`);
  shown++;
};

for (const line of text.split(/\r?\n/)) {
  const failed = line.match(/^\s*not ok \d+ - (.*)$/);
  if (failed) {
    flush();
    cur = { name: failed[1].replace(/\s*#.*$/, '').trim(), file: null, line: null, errorLines: [], inError: false, inStack: false };
    continue;
  }
  if (!cur) continue;
  const loc = line.match(/^\s*location: ['"]?(.+?):(\d+):\d+['"]?\s*$/);
  if (loc && !cur.file) {
    const rel = loc[1].replace(/^.*?(server\/|src\/|tests\/)/, '$1');
    if (/^(server|src|tests)\/[\w./-]+\.test\.ts$/.test(rel)) { cur.file = rel; cur.line = Number(loc[2]); }
    continue;
  }
  if (/^\s*error: \|-\s*$/.test(line)) { cur.inError = true; continue; }
  if (/^\s*stack: \|-\s*$/.test(line)) { cur.inStack = true; continue; }
  if (cur.inStack) {
    if (/^\s*\.\.\.\s*$/.test(line)) { cur.inStack = false; continue; }
    if (cur.errorLines.length < 8) cur.errorLines.push(line.trim());
    continue;
  }
  if (/^\s*error:\s*(.+)$/.test(line)) { cur.errorLines.push(line.replace(/^\s*error:\s*/, '').trim()); continue; }
  if (cur.inError) {
    if (/^\s*\.\.\.\s*$/.test(line)) { cur.inError = false; continue; }
    cur.errorLines.push(line.trim());
  }
}
flush();
process.exit(0);
