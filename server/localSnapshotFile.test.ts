import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { writeLocalSnapshot } from './localSnapshotFile';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

async function isolated(run: (file: string, root: string) => void | Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-snapshot-'));
  try { await run(path.join(root, 'state.json'), root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const old = '{"synthetic":"old"}', next = '{"synthetic":"new","complete":true}';

test('replacement syncs complete staged file before publish and parent afterward', t => isolated((file, root) => {
  fs.writeFileSync(file, old); const events: string[] = [];
  const sync = fs.fsyncSync, rename = fs.renameSync;
  t.mock.method(fs, 'fsyncSync', (fd: number) => { events.push(fs.fstatSync(fd).isDirectory() ? 'directory' : 'file'); sync(fd); });
  t.mock.method(fs, 'renameSync', (source: fs.PathLike, destination: fs.PathLike) => { assert.equal(path.dirname(String(source)), root); events.push('publish'); rename(source, destination); });
  writeLocalSnapshot(file, next);
  assert.equal(fs.readFileSync(file, 'utf8'), next);
  assert.deepEqual(events, ['file', 'publish', 'directory']);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(root), ['state.json']);
}));

test('failed staged file fsync leaves old destination and no owned staging file', t => isolated((file, root) => {
  fs.writeFileSync(file, old);
  t.mock.method(fs, 'fsyncSync', () => { throw Error('PRIVATE_SYNTHETIC_IO_PAYLOAD'); });
  assert.throws(() => writeLocalSnapshot(file, next), error => error instanceof Error && /LOCAL_STATE_WRITE_FAILED/.test(error.message) && !error.message.includes('PRIVATE_SYNTHETIC'));
  assert.equal(fs.readFileSync(file, 'utf8'), old); assert.deepEqual(fs.readdirSync(root), ['state.json']);
}));

test('failed close before publish leaves old destination', t => isolated((file, root) => {
  fs.writeFileSync(file, old); const close = fs.closeSync;
  t.mock.method(fs, 'closeSync', (fd: number) => { const fileHandle = fs.fstatSync(fd).isFile(); close(fd); if (fileHandle) throw Error('synthetic close error'); });
  assert.throws(() => writeLocalSnapshot(file, next), /LOCAL_STATE_WRITE_FAILED/);
  assert.equal(fs.readFileSync(file, 'utf8'), old); assert.deepEqual(fs.readdirSync(root), ['state.json']);
}));

test('directory fsync failure is uncertain, keeps complete published file, never rolls back', t => isolated((file, root) => {
  fs.writeFileSync(file, old); const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', (fd: number) => { if (fs.fstatSync(fd).isDirectory()) throw Error('synthetic directory error'); sync(fd); });
  assert.throws(() => writeLocalSnapshot(file, next), /LOCAL_STATE_COMMIT_UNCERTAIN/);
  assert.equal(fs.readFileSync(file, 'utf8'), next); assert.deepEqual(fs.readdirSync(root), ['state.json']);
}));

test('ambiguous rename return is uncertain even when replacement actually happened', t => isolated(file => {
  fs.writeFileSync(file, old); const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (source: fs.PathLike, dest: fs.PathLike) => { rename(source, dest); throw Error('synthetic uncertain return'); });
  assert.throws(() => writeLocalSnapshot(file, next), /LOCAL_STATE_COMMIT_UNCERTAIN/);
  assert.equal(fs.readFileSync(file, 'utf8'), next);
}));

test('exclusive staging collision never deletes somebody else\'s file', t => isolated((file, root) => {
  fs.writeFileSync(file, old); const open = fs.openSync; let collision = '';
  t.mock.method(fs, 'openSync', (...args: Parameters<typeof fs.openSync>) => {
    if (args[1] === 'wx') { collision = String(args[0]); const fd = open(collision, 'w', 0o600); fs.writeFileSync(fd, 'unrelated stage'); fs.closeSync(fd); }
    return open(...args);
  });
  assert.throws(() => writeLocalSnapshot(file, next), /LOCAL_STATE_WRITE_FAILED/);
  assert.equal(fs.readFileSync(file, 'utf8'), old); assert.equal(fs.readFileSync(collision, 'utf8'), 'unrelated stage');
  assert.equal(fs.readdirSync(root).length, 2);
}));

test('first publication is exclusive and leaves only a complete final file', () => isolated((file, root) => {
  writeLocalSnapshot(file, next, true);
  assert.equal(fs.readFileSync(file, 'utf8'), next); assert.deepEqual(fs.readdirSync(root), ['state.json']);
  assert.throws(() => writeLocalSnapshot(file, old, true), /LOCAL_STATE_WRITE_FAILED/);
  assert.equal(fs.readFileSync(file, 'utf8'), next);
}));

test('first publication race preserves the other writer and reports uncertainty', t => isolated(file => {
  const link = fs.linkSync;
  t.mock.method(fs, 'linkSync', (source: fs.PathLike, dest: fs.PathLike) => { fs.writeFileSync(dest, old); link(source, dest); });
  assert.throws(() => writeLocalSnapshot(file, next, true), /LOCAL_STATE_COMMIT_UNCERTAIN/);
  assert.equal(fs.readFileSync(file, 'utf8'), old);
}));

test('known symlink destination is refused without following or replacing it', () => isolated(file => {
  const outside = file + '.target'; fs.writeFileSync(outside, old); fs.symlinkSync(outside, file);
  assert.throws(() => writeLocalSnapshot(file, next), /LOCAL_STATE_WRITE_FAILED/);
  assert.equal(fs.lstatSync(file).isSymbolicLink(), true); assert.equal(fs.readFileSync(outside, 'utf8'), old);
}));

test('known symlink immediate parent is refused', () => isolated((file, root) => {
  const actual = path.join(root, 'actual'); fs.mkdirSync(actual); const link = path.join(root, 'link'); fs.symlinkSync(actual, link);
  assert.throws(() => writeLocalSnapshot(path.join(link, 'state.json'), next), /LOCAL_STATE_WRITE_FAILED/);
  assert.deepEqual(fs.readdirSync(actual), []);
}));

for (const phase of ['before-publish', 'after-publish']) {
  test(`real child SIGKILL ${phase} leaves complete old or new snapshot, never partial`, () => isolated(async (file, root) => {
    fs.writeFileSync(file, old);
    const script = `import fs from 'node:fs'; import { writeLocalSnapshot } from './server/localSnapshotFile.ts';
      if (process.env.PHASE === 'before-publish') fs.renameSync = () => { process.kill(process.pid, 'SIGKILL'); };
      else { const sync = fs.fsyncSync; fs.fsyncSync = fd => { if (fs.fstatSync(fd).isDirectory()) process.kill(process.pid, 'SIGKILL'); sync(fd); }; }
      writeLocalSnapshot(process.env.STATE_FILE, process.env.NEXT); process.exit(7);`;
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], { env: { ...baselineEnvironment(root), PHASE: phase, STATE_FILE: file, NEXT: next }, stdio: 'ignore' });
    let timedOut = false; const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 15000);
    const result = await new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => { child.once('error', reject); child.once('close', (code, signal) => resolve({ code, signal })); }).finally(() => clearTimeout(timer));
    assert.equal(timedOut, false); assert.equal(result.signal, 'SIGKILL');
    const bytes = fs.readFileSync(file, 'utf8'); assert.equal(bytes, phase === 'before-publish' ? old : next); assert.doesNotThrow(() => JSON.parse(bytes));
    // Orphan stage is never promoted. A later explicit write uses a fresh name.
    writeLocalSnapshot(file, next); assert.equal(fs.readFileSync(file, 'utf8'), next);
  }));
}

test('first-publication staging cleanup failure is uncertain, never deletes final file', t => isolated((file, root) => {
  const unlink = t.mock.method(fs, 'unlinkSync', () => { throw Error('synthetic cleanup failure'); });
  try {
    assert.throws(() => writeLocalSnapshot(file, next, true), /LOCAL_STATE_COMMIT_UNCERTAIN/);
    assert.equal(fs.readFileSync(file, 'utf8'), next); assert.equal(fs.readdirSync(root).filter(p => p.endsWith('.tmp')).length, 1);
  } finally { unlink.mock.restore(); }
}));
