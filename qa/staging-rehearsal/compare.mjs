// node cmp.mjs a.json b.json -> prints differences, exit 1 if any
import fs from 'node:fs';
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
const diffs = [];
const walk = (x, y, p) => {
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${p}.${k}`); return; }
  diffs.push(`${p}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
};
walk(a.tenants, b.tenants, 'tenants');
console.log(diffs.length ? diffs.join('\n') : 'IDENTICAL');
process.exit(diffs.length ? 1 : 0);
