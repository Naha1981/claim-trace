import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { restoreDurableFiles, flushDurableFiles, resetDurableMirrorForTest, durableStatus, type Queryable } from './durableMirror';

const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const row = (name: string, text = 'synthetic backup') => { const content = Buffer.from(text); return { path: `default/${name}`, content, sha256: digest(content) }; };
function fixture(rows: any[]) {
  const queries: string[] = [];
  const db: Queryable = { async query(sql) { queries.push(sql); return { rows: sql.startsWith('SELECT') ? rows : [] }; } };
  return { db, queries };
}
async function isolated(run: (root: string) => Promise<void>) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-integrity-'));
  resetDurableMirrorForTest();
  try { await run(parent); } finally { resetDurableMirrorForTest(); fs.rmSync(parent, { recursive: true, force: true }); }
}

test('restore verifies every digest before overwriting any local file, and cannot flush after rejection', () => isolated(async root => {
  fs.writeFileSync(path.join(root, 'identity.json'), 'existing synthetic account');
  const broken = row('workspaces/ws_synthetic.json'); broken.sha256 = '0'.repeat(64);
  const { db, queries } = fixture([row('identity.json', 'new synthetic account'), broken]);
  await assert.rejects(restoreDurableFiles(db, root), /DURABLE_RESTORE_INTEGRITY/);
  assert.equal(fs.readFileSync(path.join(root, 'identity.json'), 'utf8'), 'existing synthetic account');
  assert.equal(fs.existsSync(path.join(root, 'workspaces')), false);
  assert.equal(durableStatus().connected, false);
  assert.equal(durableStatus().files_synced, 0);
  assert.equal(await flushDurableFiles(root), 0);
  assert.equal(queries.some(q => /^(INSERT|DELETE)/.test(q)), false);
}));

for (const bad of ['not-a-digest', '', null, 'a'.repeat(63), 'A'.repeat(64)]) {
  test(`malformed digest refused (${String(bad).length} characters)`, () => isolated(async root => {
    const r = { ...row('identity.json'), sha256: bad };
    await assert.rejects(restoreDurableFiles(fixture([r]).db, root), /DURABLE_RESTORE_INTEGRITY/);
    assert.deepEqual(fs.readdirSync(root), []);
  }));
}

test('non-bytea contents are refused rather than coerced into trusted bytes', () => isolated(async root => {
  await assert.rejects(restoreDurableFiles(fixture([{ ...row('identity.json'), content: 'synthetic backup' }]).db, root), /DURABLE_RESTORE_INTEGRITY/);
  assert.deepEqual(fs.readdirSync(root), []);
}));

test('verified binary and empty files restore byte-for-byte; first flush is unchanged', () => isolated(async root => {
  const binary = Buffer.from([0, 255, 1, 128, 0]);
  const { db, queries } = fixture([{ path: 'default/blobs/original.bin', content: binary, sha256: digest(binary) }, row('empty', '')]);
  assert.equal(await restoreDurableFiles(db, root), 2);
  assert.deepEqual(fs.readFileSync(path.join(root, 'blobs/original.bin')), binary);
  assert.equal(fs.readFileSync(path.join(root, 'empty')).length, 0);
  assert.equal(fs.statSync(path.join(root, 'blobs/original.bin')).mode & 0o777, 0o600);
  assert.equal(await flushDurableFiles(root), 0);
  assert.equal(queries.some(q => /^(INSERT|DELETE)/.test(q)), false);
}));

for (const name of ['default/../escape', 'other/identity.json', 'default//absolute', 'default/a/../identity.json', 'default/a\\identity.json', 'default/identity.json.tmp']) {
  test(`unsafe/noncanonical mirror path refused: ${name}`, () => isolated(async root => {
    await assert.rejects(restoreDurableFiles(fixture([{ ...row('safe'), path: name }]).db, root), /DURABLE_RESTORE_PATH/);
    assert.deepEqual(fs.readdirSync(root), []);
  }));
}

test('duplicate and file/directory collision snapshots are rejected before writes', () => isolated(async root => {
  await assert.rejects(restoreDurableFiles(fixture([row('a'), row('a')]).db, root), /DURABLE_RESTORE_PATH/);
  assert.deepEqual(fs.readdirSync(root), []);
  await assert.rejects(restoreDurableFiles(fixture([row('a/b'), row('a')]).db, root), /DURABLE_RESTORE_PATH/);
  assert.deepEqual(fs.readdirSync(root), []);
}));

test('symlink parents and destinations cannot redirect restored bytes outside root', () => isolated(async parent => {
  const root = path.join(parent, 'data'); const outside = path.join(parent, 'outside');
  fs.mkdirSync(root); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'identity.json'), 'untouched');
  fs.symlinkSync(outside, path.join(root, 'workspaces'));
  await assert.rejects(restoreDurableFiles(fixture([row('workspaces/identity.json')]).db, root), /DURABLE_RESTORE_PATH/);
  fs.symlinkSync(path.join(outside, 'identity.json'), path.join(root, 'identity.json'));
  await assert.rejects(restoreDurableFiles(fixture([row('identity.json')]).db, root), /DURABLE_RESTORE_PATH/);
  assert.equal(fs.readFileSync(path.join(outside, 'identity.json'), 'utf8'), 'untouched');
}));

test('failed database read never makes mirror connected or starts writes', () => isolated(async root => {
  const db: Queryable = { async query(sql) { if (sql.startsWith('SELECT')) throw Error('synthetic unavailable'); return { rows: [] }; } };
  await assert.rejects(restoreDurableFiles(db, root), /synthetic unavailable/);
  assert.equal(durableStatus().connected, false);
  assert.equal(await flushDurableFiles(root), 0);
}));

test('an already active mirror refuses replacement without losing its connection', () => isolated(async root => {
  await restoreDurableFiles(fixture([row('identity.json')]).db, root);
  await assert.rejects(restoreDurableFiles(fixture([row('identity.json', 'replacement')]).db, root), /DURABLE_RESTORE_ALREADY_INITIALIZED/);
  assert.equal(fs.readFileSync(path.join(root, 'identity.json'), 'utf8'), 'synthetic backup');
  assert.equal(durableStatus().connected, true);
}));

test('symlink restore root is refused before any writes', () => isolated(async parent => {
  const outside = path.join(parent, 'outside'); const root = path.join(parent, 'root');
  fs.mkdirSync(outside); fs.symlinkSync(outside, root);
  await assert.rejects(restoreDurableFiles(fixture([row('identity.json')]).db, root), /DURABLE_RESTORE_PATH/);
  assert.deepEqual(fs.readdirSync(outside), []);
}));

test('concurrent restore is refused while first database read is pending', () => isolated(async root => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const db: Queryable = { async query(sql) { if (sql.startsWith('SELECT')) await wait; return { rows: [] }; } };
  const restoring = restoreDurableFiles(db, root);
  await assert.rejects(restoreDurableFiles(fixture([]).db, root), /DURABLE_RESTORE_ALREADY_INITIALIZED/);
  release();
  assert.equal(await restoring, 0);
  assert.equal(durableStatus().connected, true);
}));

test('failed file replace preserves original, cleans staging file and does not activate mirror', t => isolated(async root => {
  fs.writeFileSync(path.join(root, 'identity.json'), 'keep original');
  const rename = t.mock.method(fs, 'renameSync', () => { throw Error('synthetic disk failure'); });
  try {
    await assert.rejects(restoreDurableFiles(fixture([row('identity.json')]).db, root), /synthetic disk failure/);
    assert.equal(fs.readFileSync(path.join(root, 'identity.json'), 'utf8'), 'keep original');
    assert.deepEqual(fs.readdirSync(root), ['identity.json']);
    assert.equal(durableStatus().connected, false);
    assert.equal(durableStatus().files_synced, 0);
    assert.equal(await flushDurableFiles(root), 0);
  } finally { rename.mock.restore(); }
}));

test('path and digest validation errors do not disclose backup content or stored paths', () => isolated(async root => {
  const marker = 'PRIVATE_SYNTHETIC_SENTINEL';
  const invalid = { ...row(`${marker}.json`, marker), sha256: 'invalid' };
  await assert.rejects(restoreDurableFiles(fixture([invalid]).db, root), error => {
    assert(error instanceof Error);
    assert.match(error.message, /DURABLE_RESTORE_INTEGRITY/);
    assert.equal(error.message.includes(marker), false);
    return true;
  });
}));

test('exclusive staging collision never removes someone else\'s file', t => isolated(async root => {
  const originalOpen = fs.openSync;
  let otherFile = '';
  const open = t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => {
    if (args[1] === 'wx') {
      otherFile = String(args[0]);
      const fd = originalOpen(otherFile, 'w', 0o600);
      fs.writeFileSync(fd, 'unrelated staging file'); fs.closeSync(fd);
    }
    return originalOpen(...args);
  });
  try {
    await assert.rejects(restoreDurableFiles(fixture([row('identity.json')]).db, root), { code: 'EEXIST' });
    assert.equal(fs.readFileSync(otherFile, 'utf8'), 'unrelated staging file');
    assert.equal(fs.existsSync(path.join(root, 'identity.json')), false);
    assert.equal(durableStatus().connected, false);
  } finally { open.mock.restore(); }
}));
