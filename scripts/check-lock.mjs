// Fails if a locked test is missing, renamed or marked skip. Run by npm run gate:lock.
import fs from 'node:fs';
const lock = JSON.parse(fs.readFileSync('docs/LOCKED.json', 'utf8'));
let bad = 0;
const uniq = new Set(lock.locked.map(t => t.n)).size;
if (uniq !== 38) { console.error(`LOCKED list must cover 38 tests, covers ${uniq}`); bad++; }
for (const t of [...lock.locked, ...(lock.also_locked || [])].map((x, i) => ({ n: x.n ?? `extra-${i}`, ...x }))) {
  const src = fs.readFileSync(`tests/e2e/${t.spec}`, 'utf8');
  const i = src.indexOf(`test('${t.title}'`);
  if (i < 0) { console.error(`Lock ${t.n} ${t.name}: test "${t.title}" not found in ${t.spec}`); bad++; }
  else if (/test\.(skip|fixme)\(\s*'/.test(src.slice(i - 12, i + 12))) { console.error(`Lock ${t.n}: test is skipped`); bad++; }
}
if (bad) process.exit(1);
console.log(`Lock check: ${uniq} locked tests (v7 PASS list) present.`);
