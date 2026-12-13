import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// render.staging.yaml: the ClaimTrace Assistant staging copy. Same clean-host rules as the other
// blueprints for the web app, plus the Assistant rules: a private per-insurer service with its own
// disk and a generated secret, no AI or outside-service keys while decisions D1 to D5 are held,
// and never the live demo service or the main branch. Fixed-shape text checks.
const s = fs.readFileSync('render.staging.yaml', 'utf8');
const blocks = s.split(/^  - type: /m).slice(1).map((b) => `  - type: ${b}`);
const web = blocks.find((b) => b.startsWith('  - type: web'))!;
const pserv = blocks.filter((b) => b.startsWith('  - type: pserv'));
const value = (block: string, key: string) => {
  const m = [...block.matchAll(new RegExp(`^      - key: ${key}\\r?\\n        value: ([^\\r\\n]+)$`, 'gm'))];
  assert.equal(m.length, 1, `exactly one ${key}`);
  return m[0][1].replace(/^"|"$/g, '');
};

test('staging web app boots with the same clean-host settings as the other blueprints', () => {
  assert.ok(web, 'one web service');
  assert.equal(value(web, 'NODE_VERSION'), fs.readFileSync('.nvmrc', 'utf8').trim());
  assert.equal(value(web, 'NODE_ENV'), 'production');
  assert.equal(value(web, 'CLAIMTRACE_DATA_MODE'), 'synthetic');
  assert.equal(value(web, 'CLAIMTRACE_MODEL_MODE'), 'rules_only');
  assert.equal(value(web, 'NAHASHIELD_LOGIN'), 'on');
  assert.equal(value(web, 'CLAIMTRACE_ASSISTANT'), 'on');
  assert.match(web, /^    buildCommand: npm ci --include=dev && npm run build$/m);
  assert.match(web, /^    autoDeploy: false$/m);
  assert.match(web, /^      - key: NAHASHIELD_AUTH_SECRET\r?\n        generateValue: true$/m);
  assert.match(web, /^    name: claimtrace-staging$/m, 'never the live demo service');
});

test('each Assistant copy is a private service with its own disk, tenant and generated secret', () => {
  assert.ok(pserv.length >= 1);
  for (const b of pserv) {
    assert.match(b, /^    startCommand: npx tsx server\/assistant\/serviceMain\.ts$/m);
    assert.match(b, /^    disk:\r?\n      name: [a-z0-9-]+\r?\n      mountPath: \/data$/m, 'own disk');
    assert.match(value(b, 'ASSISTANT_TENANT'), /^ten_[a-z0-9_]+$/);
    assert.match(b, /^      - key: ASSISTANT_SERVICE_SECRET\r?\n        generateValue: true$/m, 'generated secret');
    assert.match(b, /^    autoDeploy: false$/m);
    const name = /^    name: ([a-z0-9-]+)$/m.exec(b)![1];
    const tenant = value(b, 'ASSISTANT_TENANT').toUpperCase();
    assert.match(web, new RegExp(`CLAIMTRACE_ASSISTANT_URL_${tenant}\\r?\\n        fromService:\\r?\\n          type: pserv\\r?\\n          name: ${name}\\r?\\n          property: hostport`), 'web reaches this copy by its private address');
    assert.match(web, new RegExp(`CLAIMTRACE_ASSISTANT_SECRET_${tenant}\\r?\\n        fromService:\\r?\\n          type: pserv\\r?\\n          name: ${name}\\r?\\n          envVarKey: ASSISTANT_SERVICE_SECRET`), 'secret shared from this copy only');
  }
  const tenants = pserv.map((b) => value(b, 'ASSISTANT_TENANT'));
  assert.equal(new Set(tenants).size, tenants.length, 'one copy per insurer, never shared');
});

test('staging holds the five provider decisions: no AI, outside-service or voice keys, not the main branch', () => {
  for (const key of ['OPENAI', 'ANTHROPIC', 'GEMINI', 'OPENROUTER', 'XAI', 'COMPOSIO', 'ELEVENLABS', 'FISH_AUDIO', 'BOAT', 'POSTHOG', 'SENTRY', 'OMB_']) assert.ok(!s.includes(key), `${key} is not configured`);
  assert.ok(!/^    branch: main$/m.test(s), 'staging never deploys main');
  assert.ok(!/fromDatabase:/.test(s));
  assert.ok(!s.includes('sync: false'), 'no prompts for keys');
});
