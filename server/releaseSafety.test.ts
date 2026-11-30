import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { NahaShieldStore } from './store';
import { dataPath } from './dataPaths';
import { EvidenceOriginals } from './evidenceOriginals';
import { sha256Hex } from '../src/lib/engine/vault';
import { legacyIdentity } from './legacyIdentity';

const evidence = { case_ref: 'SYN-RELEASE', title: 'Synthetic release evidence', content_summary: 'Synthetic facts only', evidence_tag: 'Unknown' as const, source_adapter: 'release regression', uploader_id: 'synthetic-reviewer', actor_role: 'head_of_forensics' as const, access_authority: 'Synthetic test only' };

test('browser-safe SHA-256 preserves existing UTF-8 seals', () => {
  for (const text of ['', 'abc', 'a'.repeat(10000), 'Johannesburg — résumé 🇿🇦', '\u0000\ud800\ufffd']) {
    assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'));
  }
});

test('concurrent appends preserve tenant organization, a valid chain and restart durability', async () => {
  const id = 'ws_' + randomBytes(16).toString('hex');
  const file = dataPath('workspaces', id + '.json');
  try {
    const store = new NahaShieldStore(id); await store.init();
    const initial = store.getSnapshot().evidence_items.length;
    const appended = await Promise.all(Array.from({ length: 8 }, (_, i) => store.appendEvidence({ ...evidence, title: evidence.title + i })));
    assert.equal(new Set(appended.map(i => i.evidence_id)).size, 8);
    assert(appended.every(item => item.org_id === id));
    assert.equal(store.getSnapshot().vault_verification.valid, true);
    const reloaded = new NahaShieldStore(id); await reloaded.init();
    assert.equal(reloaded.getSnapshot().evidence_items.length, initial + 8);
    assert.equal(reloaded.getSnapshot().vault_verification.valid, true);
    assert.equal(reloaded.getSnapshot().audit_log[0].org_id, id);
  } finally { fs.rmSync(file, { force: true }); }
});

test('unreadable persisted workspaces are not replaced with seeded success', async () => {
  const id = 'ws_' + randomBytes(16).toString('hex');
  const file = dataPath('workspaces', id + '.json');
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'CORRUPT-SYNTHETIC-TEST');
  try {
    await assert.rejects(() => new NahaShieldStore(id).init(), /no seed replacement/i);
    assert.equal(fs.readFileSync(file, 'utf8'), 'CORRUPT-SYNTHETIC-TEST');
  } finally { fs.rmSync(file, { force: true }); }
});

test('bearer workspace roles ignore spoofed legacy headers and refuse incompatible writes', async () => {
  const app = express();
  app.use((req, _res, next) => { (req as any).authUser = { user: { user_id: 'synthetic-finance', role: 'finance', tenant_id: 'synthetic-tenant' }, via: 'token' }; next(); });
  app.use(legacyIdentity);
  app.get('/state', (req, res) => res.json({ role: req.headers['x-nahashield-role'], actor: (req as any).namedReviewer.id }));
  app.post('/vault/evidence', (_req, res) => res.json({ unexpected: true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  try {
    const state = await (await fetch(base + '/state', { headers: { 'x-nahashield-role': 'head_of_forensics' } })).json();
    assert.deepEqual(state, { role: 'finance_cfo', actor: 'synthetic-finance' });
    assert.equal((await fetch(base + '/vault/evidence', { method: 'POST' })).status, 403);
  } finally { await new Promise<void>(r => server.close(() => r())); }
});

test('backup and restore round-trip SQLite and private files; corrupt backup refuses restore', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'claimtrace-backup-'));
  const source = path.join(root, 'source'), backup = path.join(root, 'backup'), restored = path.join(root, 'restored');
  fs.mkdirSync(source); fs.writeFileSync(path.join(source, 'workspace-signing-key'), 'SYNTHETIC-TEST-KEY');
  const db = new DatabaseSync(path.join(source, 'versioned-api.sqlite'));
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE probe(value TEXT); INSERT INTO probe VALUES('SYNTHETIC');");
  try {
    const run = (script: string, args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, NAHASHIELD_DATA_DIR: source } });
    const copied = run('scripts/backup-data.mjs', [backup]); assert.equal(copied.status, 0, copied.stderr);
    const restoredResult = run('scripts/restore-data.mjs', [backup, restored]); assert.equal(restoredResult.status, 0, restoredResult.stderr);
    const copy = new DatabaseSync(path.join(restored, 'versioned-api.sqlite'), { readOnly: true });
    assert.equal(copy.prepare('SELECT value FROM probe').get()!.value, 'SYNTHETIC'); copy.close();
    assert.equal(fs.readFileSync(path.join(restored, 'workspace-signing-key'), 'utf8'), 'SYNTHETIC-TEST-KEY');
    fs.writeFileSync(path.join(backup, 'workspace-signing-key'), 'CORRUPTED');
    assert.notEqual(run('scripts/restore-data.mjs', [backup, path.join(root, 'refused')]).status, 0);
    assert.equal(fs.existsSync(path.join(root, 'refused')), false);
  } finally { db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});


test('retained evidence originals are tenant-scoped and fail closed after byte tampering', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'claimtrace-originals-'));
  const originals = new EvidenceOriginals(root), bytes = Buffer.from('SYNTHETIC ORIGINAL ONLY');
  const hash = createHash('sha256').update(bytes).digest('hex');
  try {
    originals.put('tenant-A', hash, bytes);
    assert.deepEqual(originals.read('tenant-A', hash), bytes);
    assert.throws(() => originals.read('tenant-B', hash));
    assert.throws(() => originals.put('tenant-A', hash, Buffer.from('DIFFERENT')));
    const file = path.join(root, createHash('sha256').update('tenant-A').digest('hex'), hash);
    fs.writeFileSync(file, 'ALTERED');
    assert.throws(() => originals.read('tenant-A', hash), /integrity/);
    assert.throws(() => originals.put('tenant-A', hash, bytes), /integrity/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('v2 record seals bind attachment metadata and preserve verified original bytes after restart', async () => {
  const id = 'ws_' + randomBytes(16).toString('hex'), bytes = Buffer.from('SYNTHETIC DOCUMENT');
  const file = dataPath('workspaces', id + '.json');
  const originalsDir = dataPath('evidence-originals', createHash('sha256').update(id).digest('hex'));
  const meta = { filename: 'synthetic.txt', mime_type: 'text/plain' as const, byte_size: bytes.length, binary_sha256: createHash('sha256').update(bytes).digest('hex'), capture_mode: 'drag_drop' as const, document_class: 'Insurance Document / Statement' as const, pii_redactions_count: 0, extracted_refs: [], record_count: null };
  try {
    const store = new NahaShieldStore(id); await store.init();
    const item = await store.appendEvidence({ ...evidence, attachment_meta: meta, original_bytes: bytes });
    assert.equal(item.seal_version, 2);
    const restarted = new NahaShieldStore(id); await restarted.init();
    assert.equal(restarted.getSnapshot().vault_verification.valid, true);
    assert.deepEqual(restarted.readEvidenceOriginal(item.evidence_id).bytes, bytes);
    // PostgreSQL JSONB may reorder keys. This must not invalidate an intact seal.
    const persistedItem = restarted.getSnapshot().evidence_items.at(-1)!;
    persistedItem.attachment_meta = Object.fromEntries(Object.entries(persistedItem.attachment_meta!).reverse()) as any;
    assert.equal(restarted.getSnapshot().vault_verification.valid, true);
    persistedItem.attachment_meta!.binary_sha256 = '0'.repeat(64);
    assert.equal(restarted.getSnapshot().vault_verification.valid, false);
    assert.throws(() => restarted.readEvidenceOriginal(item.evidence_id), /verification/);
  } finally { fs.rmSync(file, { force: true }); fs.rmSync(originalsDir, { recursive: true, force: true }); }
});
