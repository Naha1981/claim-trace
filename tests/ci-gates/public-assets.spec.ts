import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Everything in public/ is served to anyone on the internet by every deployment. Found in the
// 16 Dec 2026 staging rehearsal: internal planning notes and build prompts sat in
// public/assets/aistudio and were readable at /assets/aistudio/... on every server.
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('public/ holds no notes, plans, prompts or files without a type', () => {
  for (const f of walk('public')) {
    const base = path.basename(f);
    const sample = f.startsWith(path.join('public', 'samples') + path.sep) && /SYNTHETIC/.test(base); // made-up practice files, public on purpose
    assert.ok(!/\.(key|pem|env|log|sql)$/i.test(base), `${f} would be public`);
    assert.ok(sample || !/\.(md|docx?|xlsx?|pptx?)$/i.test(base), `${f} would be public (only SYNTHETIC samples in public/samples may be documents)`);
    assert.ok(/\.[a-z0-9]+$/i.test(base) || base === '.nojekyll' || /^(COPYING|LICEN[CS]E|NOTICE|AUTHORS|README)$/.test(base), `${f} has no file type (pasted note?)`);
    assert.ok(!/^Paste_|plan__|execution-plan/i.test(base), `${f} looks like a pasted note or plan`);
  }
  assert.ok(!fs.existsSync('public/assets'), 'public/assets would mix with the compiled, hashed /assets files');
});

test('compiled /assets files are cached for a year; the app shell never', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  assert.match(src, /HASHED_ASSET\.test\(fp\)\)res\.setHeader\('Cache-Control','public, max-age=31536000, immutable'\)/);
  assert.match(src, /app\.get\('\*', \(_req, res\) => \{\n\s+res\.setHeader\('Cache-Control','no-store'\);/);
});
