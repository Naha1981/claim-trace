import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Fixed-shape text contracts for the free insurer demo Blueprint, not a YAML parser, Render API or deployment test.
const source = fs.readFileSync('render.demo.yaml', 'utf8');
function value(key: string) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...source.matchAll(new RegExp(`^      - key: ${escaped}\\r?\\n        value: ([^\\r\\n]+)$`, 'gm'))];
  assert.equal(matches.length, 1, `Expected exactly one literal ${key} value in the demo Blueprint`);
  return matches[0][1].replace(/^"|"$/g, '');
}

test('demo Blueprint pins the CI Node version and builds locked dependencies from main without auto-deploy', () => {
  const pinned = fs.readFileSync('.nvmrc', 'utf8').trim();
  assert.equal(value('NODE_VERSION'), pinned);
  assert(fs.readFileSync('.github/workflows/ci.yml', 'utf8').includes(`node-version: '${pinned}'`));
  assert.match(source, /^    branch: main$/m);
  assert.match(source, /^    buildCommand: npm ci --include=dev && npm run build$/m);
  assert.match(source, /^    startCommand: npm start$/m);
  assert.match(source, /^    healthCheckPath: \/api\/health$/m);
  assert.match(source, /^    autoDeploy: false$/m);
});

test('demo Blueprint is free-only: no database, disk, paid plan or model key', () => {
  assert.equal([...source.matchAll(/^    plan: (\S+)$/gm)].map((m) => m[1]).join(','), 'free');
  assert(!/^databases:|^    disk:/m.test(source));
  for (const forbidden of ['DATABASE_URL', 'GEMINI_API_KEY', 'NAHASHIELD_ACCESS_CODE', 'CLAIMTRACE_LOCAL_MODEL_URL', 'OSINT_', 'RESEARCH_']) assert(!source.includes(forbidden), forbidden);
});

test('demo Blueprint keeps synthetic, rules-only, sign-in and scheduler-off boundaries', () => {
  assert.equal(value('CLAIMTRACE_DATA_MODE'), 'synthetic');
  assert.equal(value('CLAIMTRACE_MODEL_MODE'), 'rules_only');
  assert.equal(value('NAHASHIELD_LOGIN'), 'on');
  assert.equal(value('NAHASHIELD_SCHEDULER'), 'off');
  assert.equal(value('NAHASHIELD_REGION'), 'demo-render-synthetic-only');
});

test('demo Blueprint never contains secret values: Render generates the auth secret and prompts for users', () => {
  assert.match(source, /^      - key: NAHASHIELD_AUTH_SECRET\r?\n        generateValue: true$/m);
  assert.match(source, /^      - key: NAHASHIELD_USERS_JSON\r?\n        sync: false$/m);
  assert(!/password|@[a-z0-9-]+\.[a-z]/i.test(source.replace(/^#.*$/gm, '')));
});

test('demo Blueprint is a separate service and states its limits', () => {
  assert.match(source, /^    name: claimtrace-demo$/m);
  assert(!source.includes('name: claimtrace-test'));
  for (const marker of ['Fictional data only', 'not production approval', 'insurers host pilots themselves', 'sleeps after about 15 minutes']) assert(source.includes(marker), marker);
});

test('demo guide keeps fictional-data, sign-in and honest-claim warnings', () => {
  const guide = fs.readFileSync('docs/ops/FREE-DEMO-SETUP.md', 'utf8');
  for (const marker of ['render.demo.yaml', 'Blueprint', 'NAHASHIELD_USERS_JSON', 'Never upload real', 'claimtrace-test', 'not been tested on real claims', '/api/health']) assert(guide.includes(marker), marker);
});

test('demo Blueprint: Composio live search is demo-only, key prompted, never stored', () => {
  assert.match(source, /^      - key: COMPOSIO_API_KEY\r?\n        sync: false$/m);
  assert.equal(value('COMPOSIO_LIVE_SEARCH'), 'on');
  assert(!/ak_[A-Za-z0-9]|comp_[A-Za-z0-9]{8}/.test(source), 'no Composio key material in the Blueprint');
  assert(source.includes('replaced by the insurer'), 'states that Composio is replaced at onboarding');
  const guide = fs.readFileSync('docs/ops/FREE-DEMO-SETUP.md', 'utf8');
  for (const marker of ['COMPOSIO_API_KEY', 'demo accounts only', 'gmail.readonly', 'replaced']) assert(guide.includes(marker), marker);
});
