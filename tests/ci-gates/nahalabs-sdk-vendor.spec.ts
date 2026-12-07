import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = 'vendor/nahalabs-intelligence';
const json = (p: string) => JSON.parse(fs.readFileSync(p, 'utf8'));
function files(dir: string): string[] { return fs.readdirSync(dir).flatMap(name => { const p = path.join(dir, name); assert(!fs.lstatSync(p).isSymbolicLink(), p); return fs.statSync(p).isDirectory() ? files(p) : [p]; }); }

test('vendored SDK source and full MIT notice match reviewed owner pin byte-for-byte, with no added executable files', () => {
  const pin = json('docs/delivery/nahalabs-sdk-source-pin.json'), provenance = json(root + '/UPSTREAM.json');
  assert.equal(provenance.commit, pin.commit); assert.equal(provenance.repository, pin.repository); assert.equal(provenance.license, 'MIT');
  const expected = Object.keys(pin.source_sha256).filter(p => p.startsWith('src/') || ['LICENSE', 'package.json', 'README.md'].includes(p)).sort();
  assert.deepEqual(Object.keys(provenance.source_sha256).sort(), expected);
  assert.deepEqual(files(root).map(p => path.relative(root, p)).sort(), [...expected, 'UPSTREAM.json'].sort());
  for (const file of expected) { const hash = createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex'); assert.equal(hash, pin.source_sha256[file], file); assert.equal(hash, provenance.source_sha256[file], file); }
  assert.equal(json(root + '/package.json').license, 'MIT');
  const license = fs.readFileSync(root + '/LICENSE', 'utf8'); assert.match(license, /Permission is hereby granted/); assert.match(license, /copyright notice/); assert.match(license, /AS IS/);
});
test('application constructs actual built-in ClaimTrace SDK, with no tools/queue handlers or claim-run model bypass', () => {
  const adapter = fs.readFileSync('server/localIntelligence.ts', 'utf8'), server = fs.readFileSync('server.ts', 'utf8');
  assert(adapter.includes(json('docs/delivery/nahalabs-sdk-source-pin.json').commit)); assert.match(adapter, /vendor\/nahalabs-intelligence\/src\/index/); assert.match(adapter, /product: 'claimtrace'/); assert.match(adapter, /requireLocal: true/); assert.match(adapter, /dataClass: 'evidence'/);
  assert(!adapter.includes('registerTool(')); assert(!adapter.includes('ai.agent')); assert.match(adapter, /approve: async \(\) => false/);
  assert.match(server, /claimAgentAnalysisHandler\(store, getActorContext, holdClaimAffectingModelReply\)/);
  assert(server.indexOf("app.use('/api',isolation.middleware)") < server.indexOf('app.use(\'/api\', intelligenceScopeMiddleware'));
  for (const file of ['server.ts', 'server/freeModelChain.ts', 'server/insuranceTeam.ts', 'server/modelPolicy.ts', 'server/healthMonitor.ts']) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /@google\/genai|generateContent\(|api\.groq\.com|openrouter\.ai\/api|generativelanguage\.googleapis\.com/);
});
