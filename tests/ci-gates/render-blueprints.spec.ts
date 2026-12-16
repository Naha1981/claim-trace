import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Every Render blueprint in the repository root must start on a clean host:
// the supported Node version, a locked install, explicit synthetic/rules-only
// modes, sign-in on, a generated sign-in secret and no prompts for keys no code reads.
// Fixed-shape text checks, not a Render schema validator or a deployment test.
const BLUEPRINTS = ['render.yaml', 'render.demo.yaml', 'render.test.yaml'];
const value = (source: string, key: string) => {
  const m = [...source.matchAll(new RegExp(`^      - key: ${key}\\r?\\n        value: ([^\\r\\n]+)$`, 'gm'))];
  assert.equal(m.length, 1, `exactly one ${key}`);
  return m[0][1].replace(/^"|"$/g, '');
};

for (const file of BLUEPRINTS) {
  test(`${file} boots on a clean host with the supported settings`, () => {
    const s = fs.readFileSync(file, 'utf8');
    assert.equal(value(s, 'NODE_VERSION'), fs.readFileSync('.nvmrc', 'utf8').trim());
    assert.equal(value(s, 'NODE_ENV'), 'production');
    assert.equal(value(s, 'CLAIMTRACE_DATA_MODE'), 'synthetic');
    assert.equal(value(s, 'CLAIMTRACE_MODEL_MODE'), 'rules_only');
    assert.equal(value(s, 'NAHASHIELD_LOGIN'), 'on');
    assert.match(s, /^    buildCommand: npm ci --include=dev && npm run build$/m, 'locked install');
    assert.match(s, /^    autoDeploy: false$/m);
    assert.match(s, /^      - key: NAHASHIELD_AUTH_SECRET\r?\n        generateValue: true$/m, 'generated sign-in secret');
    assert.ok(!s.includes('GEMINI_API_KEY'), 'no prompt for a key the app never reads');
    // A database URL is never generated from the internal (non-TLS) connection string.
    assert.ok(!/fromDatabase:/.test(s), 'DATABASE_URL must be the verified-TLS external URL, set by the operator');
  });
}

// render.insurer.yaml: the insurers' own-data service. Same clean-host rules, insurer mode,
// and nothing that server/dataMode.ts would refuse at start-up.
test('render.insurer.yaml starts in insurer mode with every insurer-data control in place', () => {
  const s = fs.readFileSync('render.insurer.yaml', 'utf8');
  assert.equal(value(s, 'NODE_VERSION'), fs.readFileSync('.nvmrc', 'utf8').trim());
  assert.equal(value(s, 'NODE_ENV'), 'production');
  assert.equal(value(s, 'CLAIMTRACE_DATA_MODE'), 'insurer');
  assert.equal(value(s, 'NAHASHIELD_LOGIN'), 'on');
  assert.match(s, /^    buildCommand: npm ci --include=dev && npm run build$/m, 'locked install');
  assert.match(s, /^    autoDeploy: false$/m);
  assert.match(s, /^      - key: NAHASHIELD_AUTH_SECRET\r?\n        generateValue: true$/m, 'generated sign-in secret');
  assert.match(s, /^      - key: DATABASE_URL\r?\n        sync: false$/m, 'the operator sets the verified-TLS database URL');
  assert.ok(!/fromDatabase:/.test(s), 'DATABASE_URL must be the verified-TLS external URL, set by the operator');
  assert.ok(!/NAHASHIELD_SAMPLE_ROLES|CLAIMTRACE_DEV_PGLITE_DIR|NAHASHIELD_USERS_JSON/.test(s), 'no sample accounts or local dev database');
  assert.ok(!s.includes('GEMINI_API_KEY'), 'no prompt for a key the app never reads');
});

// An insurer's database must have backups: Render's free database plan has none, expires after
// 30 days and is then deleted (found in the 16 Dec 2026 staging rehearsal review).
test('render.insurer.yaml puts the insurer database on a paid plan with backups, never free', () => {
  const s = fs.readFileSync('render.insurer.yaml', 'utf8');
  const db = s.slice(s.indexOf('\ndatabases:'));
  assert.ok(db.length > 20, 'the blueprint declares its database');
  assert.doesNotMatch(db, /^    plan: free$/m, 'no free database for insurer data');
  assert.match(db, /^    plan: (basic|pro|accelerated)-[0-9]+(mb|gb)$/m, 'a paid Postgres plan (automated backups, point-in-time recovery)');
  assert.match(db, /^    diskSizeGB: [1-9][0-9]*$/m, 'storage set explicitly');
});

test('insurer blueprint: a persistent disk holds the data folder (evidence originals survive deploys)', () => {
  // 16 Dec 2026 staging rehearsal: without a disk a plain redeploy erased every evidence original
  // and investigation. The disk mount path and NAHASHIELD_DATA_DIR must be the same folder.
  const y = fs.readFileSync('render.insurer.yaml', 'utf8');
  const mount = /\n    disk:\n      name: [\w-]+\n      mountPath: (\/[\w/-]+)\n      sizeGB: (\d+)/.exec(y);
  assert.ok(mount, 'the claimtrace-insurer web service has a disk');
  assert.ok(Number(mount[2]) >= 1);
  assert.match(y, new RegExp(`- key: NAHASHIELD_DATA_DIR\\n        value: ${mount[1].replace(/\//g, '\\/')}\\n`), 'NAHASHIELD_DATA_DIR points at the disk');
});
