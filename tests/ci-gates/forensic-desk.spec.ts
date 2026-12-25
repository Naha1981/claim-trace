import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
for (const [name, commit, files] of [
  ['findme', '85a860357f9b6a0df2dfb16ccd495fef93a5dfa1', ['LICENSE', 'data.json', 'data.schema.json', 'findme.py']],
  ['last30days', '7b4eb89f74979945734c6c8601ef25f78e5ce476', ['LICENSE', 'dates.py']],
] as const) test(`${name}: actual upstream code/notice bytes pinned and no hooks/dependencies silently installed`, () => {
  const root = 'vendor/' + name, pin = JSON.parse(fs.readFileSync(root + '/UPSTREAM.json', 'utf8'));
  assert.equal(pin.commit, commit); assert.equal(pin.license, 'MIT'); assert.deepEqual(Object.keys(pin.source_sha256).sort(), [...files].sort()); assert.deepEqual(fs.readdirSync(root).sort(), [...files, 'UPSTREAM.json'].sort());
  for (const file of files) assert.equal(createHash('sha256').update(fs.readFileSync(root + '/' + file)).digest('hex'), pin.source_sha256[file], file);
  assert.match(fs.readFileSync(root + '/LICENSE', 'utf8'), /Permission is hereby granted/);
});
test('FindME adapter executes actual function AST and owns transport, not upstream CLI/credential imports', () => {
  const script = fs.readFileSync('scripts/findme-classify.py', 'utf8'); assert.match(script, /n.name == 'check_username'/); assert.match(script, /scope\['check_username'\]\(platform/); assert(!script.includes('import requests'));
  const server = fs.readFileSync('server.ts', 'utf8'); assert.match(server, /app.use\('\/api\/forensic-desk', forensicDeskRoutes/);
  assert(server.indexOf('forensicDeskRoutes({') > server.indexOf("app.use('/api',isolation.middleware)"));
});
test('offline shell explicitly excludes API/personal responses and is opt-in with versioned static assets', () => {
  const sw = fs.readFileSync('public/field-sw.js', 'utf8'); assert.match(sw, /credentials: 'omit'/); assert.match(sw, /__FIELD_BUILD_ID__/); assert.match(sw, /url.pathname === '\/forensic-desk'/); assert(!sw.includes("cache.put(event.request")); assert(!sw.includes("cache.addAll(['/api"));
  const index = fs.readFileSync('index.html', 'utf8'); assert(index.includes("['/sw.js','/service-worker.js'].includes")); assert(!index.includes('rs.forEach(r=>r.unregister())'));
  const main = fs.readFileSync('src/main.tsx', 'utf8');
  // Boot waits for the authenticated workspace warmup, bounded by a 10-second abort.
  assert.match(main, /fetch\('\/api\/workspace', \{ headers: authHeader\(\), signal: warmup.signal \}\)/);
  assert.match(main, /window\.setTimeout\(\(\) => warmup\.abort\(\), 10_000\)/);
  assert.match(main, /\.finally\(\(\) => window\.clearTimeout\(warmupTimer\)\)/);
  assert.match(main, /await warmupRequest;/);
  assert(main.indexOf('await warmupRequest;') < main.indexOf('createRoot(document'), 'warmup settles before React mounts');
});
test('runtime doctor reports actual host observation without claiming installed model or fabricated speed', () => {
  const result = spawnSync(process.execPath, ['scripts/local-model-doctor.mjs'], { encoding: 'utf8' }); assert.equal(result.status, 2); const report = JSON.parse(result.stdout);
  assert.equal(report.real_local_model_executed, false); assert.equal(report.tokens_per_second, null); assert(report.logical_cpus > 0); assert(report.ram_bytes > 0); assert.equal(report.offline_egress_test, 'NOT_EXECUTED');
});
