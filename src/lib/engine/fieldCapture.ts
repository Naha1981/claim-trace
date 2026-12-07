// Capture-only encrypted outbox. No bearer tokens, approvals, payments, claims
// decisions, user names or plaintext notes are persisted in queue metadata.
export interface CaptureStorage { get(key: string): Promise<any>; put(key: string, value: unknown): Promise<void>; keys(): Promise<string[]>; remove(key: string): Promise<void> }
export class BrowserCaptureStorage implements CaptureStorage {
  private async db(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open('claimtrace-field-capture-v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('encrypted'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(Error('CAPTURE_STORAGE_UNAVAILABLE')); }); }
  async get(key: string) { const db = await this.db(); try { return await new Promise<any>((resolve, reject) => { const r = db.transaction('encrypted').objectStore('encrypted').get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(Error('CAPTURE_READ_FAILED')); }); } finally { db.close(); } }
  async keys() { const db = await this.db(); try { return await new Promise<string[]>((resolve, reject) => { const r = db.transaction('encrypted').objectStore('encrypted').getAllKeys(); r.onsuccess = () => resolve(r.result.map(String)); r.onerror = () => reject(Error('CAPTURE_READ_FAILED')); }); } finally { db.close(); } }
  async put(key: string, value: unknown) { await this.write(key, value, false); }
  async remove(key: string) { await this.write(key, undefined, true); }
  private async write(key: string, value: unknown, remove: boolean) { const db = await this.db(); try { await new Promise<void>((resolve, reject) => { const tx = db.transaction('encrypted', 'readwrite'); const store = tx.objectStore('encrypted'); if (remove) store.delete(key); else store.put(value, key); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(Error('CAPTURE_WRITE_FAILED_OR_QUOTA')); }); } finally { db.close(); } }
}
const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join('');
export const captureHash = async (s: string) => hex(await crypto.subtle.digest('SHA-256', bytes(s)));
export interface FieldCapture { capture_id: string; binding: string; investigation_id: string; note: string; digest: string; state: 'ready' | 'uncertain' | 'acknowledged'; receipt?: unknown }
interface Envelope { iv: number[]; ciphertext: number[] }
export interface CaptureTransport { context(): Promise<{ binding: string }>; receipt(id: string): Promise<any | null>; send(capture: Omit<FieldCapture, 'state' | 'receipt'>): Promise<any> }
export type CaptureLease = <T>(name: string, run: () => Promise<T>) => Promise<T>;
export const browserCaptureLease: CaptureLease = (name, run) => {
  if (!navigator.locks) return Promise.reject(Error('CAPTURE_SERIALIZATION_UNAVAILABLE'));
  return navigator.locks.request(name, { mode: 'exclusive', ifAvailable: true }, lock => { if (!lock) throw Error('CAPTURE_SYNC_BUSY'); return run(); });
};
export class FieldCaptureVault {
  private key?: CryptoKey;
  private epoch = 0;
  constructor(readonly binding: string, private storage: CaptureStorage, private lease: CaptureLease = browserCaptureLease) { if (!/^[a-f0-9]{64}$/.test(binding)) throw Error('CAPTURE_SCOPE_REQUIRED'); }
  private metaKey() { return 'vault:' + this.binding; }
  private prefix() { return 'record:' + this.binding + ':'; }
  private async derive(passphrase: string, salt: Uint8Array) { if (passphrase.length < 14 || passphrase.length > 256) throw Error('Use a unique offline passphrase of at least14characters.'); const material = await crypto.subtle.importKey('raw', bytes(passphrase), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: 310000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  private async seal(label: string, value: unknown): Promise<Envelope> { if (!this.key) throw Error('CAPTURE_LOCKED'); const epoch = this.epoch; const iv = crypto.getRandomValues(new Uint8Array(12)); const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(this.binding + ':' + label) }, this.key, bytes(JSON.stringify(value))); if (epoch !== this.epoch) throw Error('CAPTURE_LOCKED'); return { iv: [...iv], ciphertext: [...new Uint8Array(ciphertext)] }; }
  private async open(label: string, envelope: Envelope) { if (!this.key) throw Error('CAPTURE_LOCKED'); const epoch = this.epoch; try { if (envelope.iv.length !== 12 || envelope.ciphertext.length > 24000) throw Error(); const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(envelope.iv), additionalData: bytes(this.binding + ':' + label) }, this.key, new Uint8Array(envelope.ciphertext)))); if (epoch !== this.epoch) throw Error('CAPTURE_LOCKED'); return value; } catch { throw Error('CAPTURE_CORRUPT_OR_WRONG_KEY_HELD_NO_DELETION'); } }
  async unlock(passphrase: string) {
    return this.lease('ct-capture:' + this.binding, async () => {
    this.lock(); const epoch = this.epoch; const meta = await this.storage.get(this.metaKey());
    if (meta) { if (meta.version !== 1 || !Array.isArray(meta.salt) || meta.salt.length !== 16) throw Error('CAPTURE_METADATA_CORRUPT_HELD'); const derived = await this.derive(passphrase, new Uint8Array(meta.salt)); if (epoch !== this.epoch) throw Error('CAPTURE_LOCKED'); this.key = derived; try { const check = await this.open('unlock', meta.check); if (check.binding !== this.binding) throw Error('CAPTURE_SCOPE_MISMATCH'); } catch (e) { this.lock(); throw e; } }
    else { const salt = crypto.getRandomValues(new Uint8Array(16)); const derived = await this.derive(passphrase, salt); if (epoch !== this.epoch) throw Error('CAPTURE_LOCKED'); this.key = derived; try { await this.storage.put(this.metaKey(), { version: 1, salt: [...salt], check: await this.seal('unlock', { binding: this.binding }) }); } catch (e) { this.lock(); throw e; } }
    if (epoch !== this.epoch) throw Error('CAPTURE_LOCKED');
    });
  }
  lock() { this.epoch++; this.key = undefined; }
  async list(): Promise<FieldCapture[]> { const out: FieldCapture[] = []; for (const key of (await this.storage.keys()).filter(k => k.startsWith(this.prefix()))) { const value = await this.open(key, await this.storage.get(key)); if (value.binding !== this.binding || !['ready', 'uncertain', 'acknowledged'].includes(value.state) || typeof value.note !== 'string' || value.note.length > 2000 || value.digest !== await captureHash(JSON.stringify({ v: 1, binding: this.binding, investigation_id: value.investigation_id, note: value.note }))) throw Error('CAPTURE_RECORD_INVALID_HELD'); out.push(value); } return out; }
  private async save(record: FieldCapture) { const key = this.prefix() + record.capture_id; await this.storage.put(key, await this.seal(key, record)); }
  async enqueue(investigation_id: string, note: string): Promise<FieldCapture> {
    return this.lease('ct-capture:' + this.binding, async () => {
      if (!/^[a-f0-9-]{36}$/.test(investigation_id) || !note.trim() || note.length > 2000) throw Error('CAPTURE_NOTE_INVALID');
      if ((await this.list()).length >= 100) throw Error('CAPTURE_QUOTA_REACHED');
      const value: FieldCapture = { capture_id: crypto.randomUUID(), binding: this.binding, investigation_id, note: note.trim(), digest: await captureHash(JSON.stringify({ v: 1, binding: this.binding, investigation_id, note: note.trim() })), state: 'ready' };
      await this.save(value); return value;
    });
  }
  async sync(transport: CaptureTransport) {
    return this.lease('ct-capture:' + this.binding, async () => {
      if ((await transport.context()).binding !== this.binding) throw Error('CAPTURE_WRONG_ACCOUNT_NO_UPLOAD');
      for (const capture of await this.list()) {
        if (capture.state === 'acknowledged') continue;
        let receipt: any = null;
        if (capture.state === 'uncertain') receipt = await transport.receipt(capture.capture_id); //404 only is safe absence
        if (!receipt) {
          capture.state = 'uncertain'; await this.save(capture); // persist ambiguity BEFORE dispatch
          const { state: _state, receipt: _receipt, ...payload } = capture;
          receipt = await transport.send(payload); // no automatic retry on unknown outcome
        }
        if (receipt?.capture_id !== capture.capture_id || receipt?.binding !== this.binding || receipt?.digest !== capture.digest || typeof receipt?.received_at !== 'string') throw Error('CAPTURE_RECEIPT_MISMATCH_HELD');
        capture.state = 'acknowledged'; capture.receipt = receipt; await this.save(capture);
      }
    });
  }
  async removeAcknowledged() { await this.lease('ct-capture:' + this.binding, async () => { for (const c of await this.list()) if (c.state === 'acknowledged') await this.storage.remove(this.prefix() + c.capture_id); }); }
}
