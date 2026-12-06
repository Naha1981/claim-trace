import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { restoreDurableFiles, flushDurableFiles, resetDurableMirrorForTest, type Queryable } from './durableMirror';

// Minimal in-memory stand-in for the ct_files table.
function fakeDb(): Queryable & { rows: Map<string, { content: Buffer; sha256: string }> } {
  const rows = new Map<string, { content: Buffer; sha256: string }>();
  return {
    rows,
    async query(text: string, p: unknown[] = []) {
      if (/^CREATE TABLE/.test(text)) return { rows: [] };
      if (/^SELECT/.test(text)) { const pre = String(p[0]).replace(/\\/g, '').slice(0, -1); return { rows: [...rows.entries()].filter(([k]) => k.startsWith(pre)).map(([k, v]) => ({ path: k, ...v })) }; }
      if (/^INSERT/.test(text)) { rows.set(String(p[0]), { content: p[1] as Buffer, sha256: String(p[2]) }); return { rows: [] }; }
      if (/^DELETE/.test(text)) { rows.delete(String(p[0])); return { rows: [] }; }
      throw new Error('unexpected query');
    },
  };
}

test('files written under the data directory survive a wipe and restore', async () => {
  const db = fakeDb();
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-a-'));
  resetDurableMirrorForTest();
  await restoreDurableFiles(db, a);
  fs.mkdirSync(path.join(a, 'workspaces'));
  fs.writeFileSync(path.join(a, 'identity.json'), '{"users":["u1"]}');
  fs.writeFileSync(path.join(a, 'workspaces', 'ws_x.json'), '{"claims":3}');
  fs.writeFileSync(path.join(a, 'identity.json.tmp'), 'half written');
  assert.equal(await flushDurableFiles(a), 2);
  assert.equal(await flushDurableFiles(a), 0, 'unchanged files are not rewritten');

  // New container: empty directory, same database.
  const b = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-b-'));
  resetDurableMirrorForTest();
  assert.equal(await restoreDurableFiles(db, b), 2);
  assert.equal(fs.readFileSync(path.join(b, 'identity.json'), 'utf8'), '{"users":["u1"]}');
  assert.equal(fs.readFileSync(path.join(b, 'workspaces', 'ws_x.json'), 'utf8'), '{"claims":3}');
  assert.equal(fs.existsSync(path.join(b, 'identity.json.tmp')), false);

  // A deleted file is removed from the database too.
  fs.rmSync(path.join(b, 'workspaces', 'ws_x.json'));
  await flushDurableFiles(b);
  assert.equal(db.rows.has('default/' + path.join('workspaces', 'ws_x.json')), false);
  resetDurableMirrorForTest();
});

test('a stored path that tries to leave the data directory rejects restore', async () => {
  const db = fakeDb();
  db.rows.set('default/../escape.txt', { content: Buffer.from('x'), sha256: 'x' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-c-'));
  resetDurableMirrorForTest();
  await assert.rejects(restoreDurableFiles(db, dir), /DURABLE_RESTORE_PATH/);
  assert.equal(fs.existsSync(path.join(dir, '..', 'escape.txt')), false);
  resetDurableMirrorForTest();
});
