#!/usr/bin/env node
// P0-8 CI gate: banned accusatory wording in user-facing copy.
// Hard rule 2: leads, never verdicts. Scans rendered copy sources (React
// components, pages, message templates, static data) for accusation terms.
// Allowed: comments, imports, the policy/rule definitions themselves
// (a rule must be able to name what it forbids), negated policy sentences
// ("never call anyone a fraudster"), and one spec-defined ledger category
// ("Criminal arrest / conviction") which names a legal event type from the
// product spec, never a person.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS = ['src/components', 'src/pages', 'src/data'];
const SCAN_FILES = ['src/App.tsx', 'server/messageTemplates.ts'];
const EXT = /\.(tsx?|jsx?|json|md)$/;

const TERMS = [
  /\bfraudster\b/i, /\bscammer\b/i, /\bcriminal\b/i, /\bguilty\b/i,
  /\bfake\b/i, /\bforged\b/i, /\bforgery\b/i, /\bliar\b/i, /\bdeceiver\b/i,
];

const SKIP_LINE = /^\s*(\/\/|\*|\/\*|import\s|export\s+(const|function|type|interface)\s+(BANNED|FORBIDDEN|NEGATION))|FORBIDDEN_WORDING|BANNED_ACCUSATION_TERMS|pattern:|label:/;
const NEGATED = /\b(never|not|no|avoid|instead|without|forbid(?:den)?|mustn't|don't|doesn't|won't|inconsistency)\b/i;
const ALLOWLIST = ['Criminal arrest / conviction']; // spec-defined ledger event_type, not an accusation

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else if (EXT.test(entry.name) && !entry.name.includes('.test.')) yield p;
  }
}

const files = [...SCAN_DIRS.flatMap((d) => [...walk(path.join(ROOT, d))]), ...SCAN_FILES.map((f) => path.join(ROOT, f))];
let failures = 0;

for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (SKIP_LINE.test(line)) return;
    for (const term of TERMS) {
      const m = term.exec(line);
      if (!m) continue;
      if (ALLOWLIST.some((a) => line.includes(a))) continue;
      // Negation anywhere on the line means policy wording, not an accusation.
      if (NEGATED.test(line)) continue;
      console.error(`BANNED WORDING ${path.relative(ROOT, file)}:${i + 1}: "${m[0]}" in: ${line.trim().slice(0, 120)}`);
      failures += 1;
    }
  });
}

if (failures > 0) {
  console.error(`\n${failures} accusatory wording violation(s). Write leads, never verdicts.`);
  process.exit(1);
}
console.log(`Wording gate: clean (${files.length} files scanned).`);
