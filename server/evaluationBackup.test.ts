import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { snapshot, verify, restore } from '../scripts/evaluation-backup.mjs';
import { DatabaseSync } from 'node:sqlite';

test('offline snapshot verifies and restores synthetic SQLite, secrets and nested files without overwriting', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-backup-'));
  try {
    const source = path.join(dir, 'source'), backup = path.join(dir, 'backup'), recovered = path.join(dir, 'recovered'); fs.mkdirSync(source);
    fs.mkdirSync(path.join(source,'workspaces')); fs.writeFileSync(path.join(source,'workspaces','synthetic.json'), '{"synthetic":true}'); fs.writeFileSync(path.join(source,'workspace-signing-key'), Buffer.alloc(32, 1));
    const db = new DatabaseSync(path.join(source,'synthetic.sqlite')); db.exec("CREATE TABLE probes(value TEXT); INSERT INTO probes VALUES('SYN-RESTORE');"); db.close();
    assert.equal(snapshot(source,backup).files.length, 3); assert.equal(verify(backup).files.length, 3);
    restore(backup,recovered);
    assert.deepEqual(fs.readFileSync(path.join(source,'workspace-signing-key')),fs.readFileSync(path.join(recovered,'workspace-signing-key')));
    const restored = new DatabaseSync(path.join(recovered,'synthetic.sqlite'), { readOnly:true }); assert.equal(restored.prepare('SELECT value FROM probes').get()!.value,'SYN-RESTORE'); restored.close();
    assert.throws(() => restore(backup,recovered),/must not exist/);
    fs.writeFileSync(path.join(backup,'data','workspaces','synthetic.json'), 'tampered'); assert.throws(() => verify(backup),/integrity/);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test('backup refuses links, unexpected files and unsafe manifest paths', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-backup-safe-'));
  try {
    const source=path.join(dir,'source'), backup=path.join(dir,'backup'); fs.mkdirSync(source); fs.writeFileSync(path.join(source,'one'),'synthetic'); snapshot(source,backup);
    fs.writeFileSync(path.join(backup,'data','extra'),'unexpected'); assert.throws(() => verify(backup),/Unexpected/); fs.unlinkSync(path.join(backup,'data','extra'));
    const manifest=JSON.parse(fs.readFileSync(path.join(backup,'manifest.json'),'utf8')); manifest.files[0].path='../escape'; fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify(manifest)); assert.throws(() => verify(backup),/Invalid/);
    fs.symlinkSync(path.join(source,'one'),path.join(source,'linked')); assert.throws(() => snapshot(source,path.join(dir,'second')),/Links/);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('a backup never carries the single-server lease left by a crashed server', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-backup-lease-'));
  try {
    const source = path.join(dir, 'source'), backup = path.join(dir, 'backup'); fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, 'identity.json'), '{}');
    fs.writeFileSync(path.join(source, '.claimtrace-writer.lock'), '{"pid":1,"host":"crashed"}');
    fs.writeFileSync(path.join(source, '.claimtrace-writer.lock.stale'), '{}');
    assert.deepEqual(snapshot(source, backup).files.map((f: { path: string }) => f.path), ['identity.json']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
