import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Fixed-shape text contracts, not a YAML parser, Render API or deployment test.
const source=fs.readFileSync('docs/ops/render-evaluation.proposed.yaml','utf8');
function value(key:string) {
  const escaped=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const matches=[...source.matchAll(new RegExp(`^      - key: ${escaped}\\r?\\n        value: ([^\\r\\n]+)$`,'gm'))];
  assert.equal(matches.length,1,`Expected exactly one literal ${key} value in this fixed-shape template`);
  return matches[0][1].replace(/^"|"$/g,'');
}
test('Render evaluation template pins the supported project and CI Node version',()=>{
  const pinned=fs.readFileSync('.nvmrc','utf8').trim();assert.equal(value('NODE_VERSION'),pinned);
  assert.equal(pinned,'24.13.0');assert(fs.readFileSync('.github/workflows/ci.yml','utf8').includes(`node-version: '${pinned}'`));
});
test('Render evaluation template builds locked dependencies including runtime tsx and never deploys automatically',()=>{
  assert.match(source,/^    branch: main$/m);assert.match(source,/^    buildCommand: npm ci --include=dev && npm run build$/m);
  assert.match(source,/^    startCommand: npm start$/m);assert.match(source,/^    autoDeploy: false$/m);assert.match(source,/^    healthCheckPath: \/api\/health$/m);
});
test('Render evaluation template explicitly keeps synthetic/rules-only/sign-in/scheduler boundaries',()=>{
  assert.equal(value('CLAIMTRACE_DATA_MODE'),'synthetic');assert.equal(value('CLAIMTRACE_MODEL_MODE'),'rules_only');
  assert.equal(value('NAHASHIELD_LOGIN'),'on');assert.equal(value('NAHASHIELD_SCHEDULER'),'off');assert.equal(value('NAHASHIELD_REGION'),'demo-render-synthetic-only');
  assert(!source.includes('GEMINI_API_KEY'));assert(!source.includes('DATABASE_URL'));assert(!source.includes('NAHASHIELD_AUTH_SECRET'));assert(!source.includes('NAHASHIELD_ACCESS_CODE'));
});
test('Render evaluation template does not provision a database/disk, assert production approval or silently increase its declared plan',()=>{
  assert.match(source,/^    plan: free$/m);assert(!/^databases:|^    disk:/m.test(source));assert(source.includes('not production approval'));assert(source.includes('not a snapshot of the live Render dashboard'));
});
test('Render handoff distinguishes observed health and SPA fallback from deployment and recovery acceptance',()=>{
  const guide=fs.readFileSync('docs/ops/RENDER-EVALUATION-HANDOFF.md','utf8');
  for(const marker of ['https://claimtrace-test.onrender.com/','B_7ckpDJ','files_synced','SPA fallback','not deployed','Do not recreate','Do not upload real','Deploy a specific commit','Render dashboard'])assert(guide.includes(marker),marker);
  assert(guide.includes('not a production handover'));assert(guide.includes('Do not disable sign-in'));
});
