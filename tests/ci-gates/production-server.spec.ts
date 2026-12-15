// Gate (15 Dec 2026, memory for a 512 MB host; docs/MEMORY.md). Production runs the built server with plain
// `node` and a heap cap, never the tsx dev toolchain; Vite and the large single-use libraries are not loaded
// at start-up. Each check fails on the code before this change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { workerFile } from '../../server/workerFile';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> };
const LAZY = ['jspdf', 'jspdf-autotable', 'exceljs', 'adm-zip', 'lucide-react'];

test('npm start runs the built server with plain node and a heap cap; npm run build makes it', () => {
  assert.equal(pkg.scripts.start, 'node --max-old-space-size=320 server/app.built.mjs');
  assert.doesNotMatch(pkg.scripts.start, /tsx/);
  assert.match(pkg.scripts.build, /^vite build && node scripts\/build-server\.mjs && /);
  assert.equal(pkg.scripts.dev, 'tsx server.ts', 'development keeps the tsx toolchain');
  // Every Render Blueprint still starts with npm start, so the cap and the built server apply there.
  for (const f of readdirSync('.').filter((n) => /^render.*\.yaml$/.test(n))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/^    startCommand: (.+)$/gm)) {
      if (!m[1].includes('server/assistant/')) assert.equal(m[1], 'npm start', `${f}: ${m[1]}`);
    }
  }
});

test('Vite is loaded only in development, and single-use libraries only when their action runs', () => {
  const server = readFileSync('server.ts', 'utf8');
  assert.doesNotMatch(server, /^import[^;]*from ['"]vite['"]/m, 'server.ts must not import vite at start-up');
  assert.match(server, /await import\('vite'\)/);
  assert.doesNotMatch(server, /^import[^;]*from ['"]\.\/src\/components\/PublicReview['"]/m);
  // Loaded only inside a worker thread or through import(), never at start-up (the bundle check below proves it).
  const workerOnly = new Set(['lazyModules.ts', 'lookbackLabJob.ts', 'leakageWorker.ts', 'lookbackLabWorker.ts']);
  for (const f of readdirSync('server').filter((n) => n.endsWith('.ts') && !n.includes('.test.') && !workerOnly.has(n))) {
    const src = readFileSync(path.join('server', f), 'utf8');
    for (const lib of LAZY) {
      assert.doesNotMatch(src, new RegExp(`^import (?!type )[^;]*from ['"]${lib}['"]`, 'm'), `server/${f} loads ${lib} at start-up; use server/lazyModules.ts`);
    }
  }
});

test('the built start-up bundle holds no Vite, no tsx and none of the single-use libraries', async () => {
  const { buildServer } = await import(pathToFileURL(path.resolve('scripts/build-server.mjs')).href) as { buildServer: (o: { write: boolean }) => Promise<{ app: { outputFiles: Array<{ path: string; text: string }> }; workers: { outputFiles: Array<{ path: string; text: string }> } }> };
  const { app, workers } = await buildServer({ write: false });
  const main = app.outputFiles.find((o) => o.path.endsWith(`${path.sep}app.built.mjs`));
  assert.ok(main, 'server/app.built.mjs is produced');
  // Static imports only: a chunk loaded later through import() is fine.
  const staticImports = [...main.text.matchAll(/^import\s[^;]*?from\s*"([^"]+)"/gm)].map((m) => m[1]);
  for (const lib of ['vite', 'tsx', ...LAZY]) assert.ok(!staticImports.some((s) => s === lib || s.startsWith(`${lib}/`)), `start-up bundle imports ${lib}`);
  assert.ok(app.outputFiles.some((o) => /built-chunks[\\/]PublicReview-[^/\\]+\.mjs$/.test(o.path)), 'the readable review is a lazy chunk');
  const names = workers.outputFiles.map((o) => path.basename(o.path));
  assert.ok(names.includes('leakageWorker.built.mjs') && names.includes('lookbackLabWorker.built.mjs'));
});

test('worker threads start from the .ts file in development and the built file in production', () => {
  const src = pathToFileURL(path.resolve('server/leakageJob.ts')).href;
  const built = pathToFileURL(path.resolve('server/app.built.mjs')).href;
  assert.equal(workerFile('leakageWorker', src).pathname, new URL('./leakageWorker.ts', src).pathname);
  assert.equal(workerFile('leakageWorker', built).pathname, new URL('./leakageWorker.built.mjs', built).pathname);
});
