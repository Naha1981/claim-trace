import test from 'node:test';
import assert from 'node:assert/strict';
import { FieldCaptureVault, type CaptureLease, type CaptureStorage, type CaptureTransport } from './fieldCapture';
class Memory implements CaptureStorage { data = new Map<string, any>(); fail = false; async get(k: string) { return structuredClone(this.data.get(k)); } async keys() { return [...this.data.keys()]; } async remove(k: string) { this.data.delete(k); } async put(k: string, v: any) { if (this.fail) throw Error('synthetic quota'); this.data.set(k, structuredClone(v)); } }
const binding = 'a'.repeat(64), other = 'b'.repeat(64), inv = '11111111-1111-4111-8111-111111111111', secret = 'a long synthetic offline passphrase';
function lease(): CaptureLease { const busy = new Set<string>(); return async (key, run) => { if (busy.has(key)) throw Error('CAPTURE_SYNC_BUSY'); busy.add(key); try { return await run(); } finally { busy.delete(key); } }; }
async function fixture(run: (f: any) => Promise<void>) { const store = new Memory(), serial = lease(), vault = new FieldCaptureVault(binding, store, serial); await vault.unlock(secret); await run({ store, vault, serial }); }
const receipt = (c: any) => ({ capture_id: c.capture_id, binding: c.binding, digest: c.digest, received_at: '2026-11-29T00:00:00Z' });
test('AES-GCM note/references encrypted at rest, restart unlock works and acknowledged-only deletion', () => fixture(async f => {
  const c = await f.vault.enqueue(inv, 'SYNTHETIC PRIVATE FIELD NOTE'); const disk = JSON.stringify([...f.store.data]); assert(!disk.includes('SYNTHETIC PRIVATE FIELD NOTE')); assert(!disk.includes(inv)); assert(!disk.includes(secret));
  f.vault.lock(); await assert.rejects(f.vault.list(), /LOCKED/);
  const restarted = new FieldCaptureVault(binding, f.store, f.serial); await restarted.unlock(secret); assert.equal((await restarted.list())[0].note, 'SYNTHETIC PRIVATE FIELD NOTE');
  await restarted.removeAcknowledged(); assert.equal((await restarted.list()).length, 1);
  await restarted.sync({ async context() { return { binding }; }, async receipt() { return null; }, async send(payload) { return receipt(payload); } }); assert.equal((await restarted.list())[0].state, 'acknowledged');
  await restarted.removeAcknowledged(); assert.equal((await restarted.list()).length, 0); assert(c.digest);
}));
test('wrong key/corrupt record held without deleting/resetting original ciphertext', () => fixture(async f => {
  await f.vault.enqueue(inv, 'private synthetic text'); const snapshot = JSON.stringify([...f.store.data]);
  const wrong = new FieldCaptureVault(binding, f.store, f.serial); await assert.rejects(wrong.unlock('different synthetic passphrase'), /CORRUPT_OR_WRONG_KEY/); assert.equal(JSON.stringify([...f.store.data]), snapshot);
  const key = (await f.store.keys()).find((k: string) => k.startsWith('record:'))!; f.store.data.get(key).ciphertext[4] ^= 1; const corrupt = JSON.stringify([...f.store.data]);
  await assert.rejects(f.vault.list(), /CORRUPT_OR_WRONG_KEY/); assert.equal(JSON.stringify([...f.store.data]), corrupt);
}));
test('wrong account never uploads; altered receipt leaves ambiguous capture for reconciliation', () => fixture(async f => {
  await f.vault.enqueue(inv, 'private synthetic text'); let sends = 0;
  await assert.rejects(f.vault.sync({ async context() { return { binding: other }; }, async receipt() { return null; }, async send() { sends++; } }), /WRONG_ACCOUNT/); assert.equal(sends, 0);
  await assert.rejects(f.vault.sync({ async context() { return { binding }; }, async receipt() { return null; }, async send(c: any) { sends++; return { ...receipt(c), digest: '0'.repeat(64) }; } }), /RECEIPT_MISMATCH/);
  assert.equal((await f.vault.list())[0].state, 'uncertain'); assert.equal(sends, 1);
}));
test('lost response after real receipt: restart reconciles before resend and records one effect', () => fixture(async f => {
  await f.vault.enqueue(inv, 'private synthetic text'); let effects = 0; const receipts = new Map();
  const transport: CaptureTransport = { async context() { return { binding }; }, async receipt(id) { return receipts.get(id) ?? null; }, async send(c) { effects++; receipts.set(c.capture_id, receipt(c)); throw Error('synthetic connection lost after server commit'); } };
  await assert.rejects(f.vault.sync(transport)); assert.equal(effects, 1); assert.equal((await f.vault.list())[0].state, 'uncertain'); f.vault.lock();
  const restarted = new FieldCaptureVault(binding, f.store, f.serial); await restarted.unlock(secret); await restarted.sync(transport); assert.equal(effects, 1); assert.equal((await restarted.list())[0].state, 'acknowledged');
}));
test('persist ambiguity before dispatch; quota failure prevents send', () => fixture(async f => {
  await f.vault.enqueue(inv, 'synthetic note'); f.store.fail = true; let effects = 0;
  await assert.rejects(f.vault.sync({ async context() { return { binding }; }, async receipt() { return null; }, async send(c: any) { effects++; return receipt(c); } })); assert.equal(effects, 0); f.store.fail = false; assert.equal((await f.vault.list())[0].state, 'ready');
}));
test('two tabs sharing lease cannot send concurrently; locked/malformed capture fails closed', () => fixture(async f => {
  const second = new FieldCaptureVault(binding, f.store, f.serial); await second.unlock(secret); await f.vault.enqueue(inv, 'synthetic note');
  let release!: () => void, started!: () => void; const entered = new Promise<void>(r => { started = r; }), wait = new Promise<void>(r => { release = r; });
  const transport = { async context() { return { binding }; }, async receipt() { return null; }, async send(c: any) { started(); await wait; return receipt(c); } };
  const first = f.vault.sync(transport); await entered; try { await assert.rejects(second.sync(transport), /SYNC_BUSY/); } finally { release(); await first; }
  for (const [ref, note] of [['not-an-id', 'synthetic'], [inv, ''], [inv, 'x'.repeat(2001)]]) await assert.rejects(second.enqueue(ref, note));
}));
test('locking during passphrase derivation cannot later silently unlock the vault', async () => {
  const store = new Memory(), v = new FieldCaptureVault(binding, store, lease());
  const unlocking = v.unlock(secret); await new Promise(r => setTimeout(r, 5)); v.lock(); await assert.rejects(unlocking, /LOCKED/);
  assert.equal((await store.keys()).length, 0);
});
