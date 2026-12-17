import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dataPath } from './dataPaths';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';
import { personKey } from './userRateLimit';

const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** Private content-addressed originals, never under the public/static tree. */
export class EvidenceOriginals {
  constructor(private root = dataPath('evidence-originals')) {}
  private filename(org: string, hash: string): string {
    if (!org || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid original evidence identity');
    return path.join(this.root, sha(org), hash);
  }
  put(org: string, expectedHash: string, bytes: Uint8Array): void {
    if (!bytes.length || bytes.length > 5 * 1024 * 1024 || sha(bytes) !== expectedHash) throw Error('Original evidence hash or size mismatch');
    const filename = this.filename(org, expectedHash);
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    let fd: number;
    try { fd = fs.openSync(filename, 'wx', 0o600); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      this.read(org, expectedHash); return;
    }
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
    catch (error) { fs.closeSync(fd); fs.rmSync(filename, { force: true }); throw error; }
    fs.closeSync(fd);
  }
  read(org: string, hash: string): Buffer {
    const bytes = fs.readFileSync(this.filename(org, hash));
    if (sha(bytes) !== hash) throw Error('Original evidence integrity check failed');
    return bytes;
  }
}

/** Roles allowed to download retained evidence originals. */
export const ORIGINAL_REVIEW_ROLES: ReadonlySet<RoleId> = new Set([
  'head_of_forensics',
  'legal_recoveries',
  'compliance_dpo',
]);

/** Signed-in account roles allowed as well. An insurer's own admin works on no review desk of its own
 * (it would fall to the finance desk), so it is named here. Tenant separation is unchanged: the store
 * is the admin's own organisation's store, so another organisation's evidence answers 404. */
export const ORIGINAL_REVIEW_ACCOUNT_ROLES: ReadonlySet<string> = new Set(['insurer_admin']);

/** Account roles that never see the claim book (same list as the server's NO_CLAIM_BOOK). */
const NO_CLAIM_BOOK_ACCOUNTS = new Set(['policyholder', 'beneficiary', 'agent', 'nahalabs_support']);

/**
 * Authenticated, audited download of a retained evidence original. Tenant
 * separation comes from the store the router is wired to: another
 * organisation's evidence id is not in this store, so it answers 404.
 */
export function evidenceOriginalsRoutes(
  getStore: () => NahaShieldStore,
  actor: (req: express.Request) => { role: RoleId; userId: string; displayName?: string },
  accountRole: (req: express.Request) => string | null = () => null,
): express.Router {
  const r = express.Router();
  r.get('/evidence/:evidenceId/original', async (req, res) => {
    const desk = actor(req);
    const account = accountRole(req);
    const viaAccount = !ORIGINAL_REVIEW_ROLES.has(desk.role) && account !== null && ORIGINAL_REVIEW_ACCOUNT_ROLES.has(account);
    // The audit row names the role that granted access.
    const a = viaAccount ? { ...desk, role: account as RoleId } : desk;
    if (!ORIGINAL_REVIEW_ROLES.has(desk.role) && !viaAccount) {
      res.status(403).json({ error: 'Original evidence access requires an authorized evidence-review role.' });
      return;
    }
    try {
      const store = getStore();
      const { bytes, item } = store.readEvidenceOriginal(String(req.params.evidenceId));
      await store.logAudit({
        actor_role: a.role,
        actor_id: a.userId,
        action: 'EVIDENCE_ORIGINAL_READ',
        object_type: 'evidence_item',
        object_id: item.evidence_id,
        // Read back on the claim's audit trail: which claim, which file, who (name as signed in) and the hash served.
        details: { binary_sha256: item.attachment_meta!.binary_sha256, case_ref: item.case_ref, filename: item.attachment_meta?.filename ?? null, reader: a.displayName ?? null },
      });
      const filename = String(item.attachment_meta?.filename || 'evidence-original')
        .replace(/[^A-Za-z0-9._-]/g, '_')
        .slice(0, 120);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(Buffer.from(bytes));
    } catch {
      res.status(404).json({ error: 'Original unavailable or integrity verification failed. No replacement was generated.' });
    }
  });
  // The claim's audit trail: who downloaded which original, when, and the SHA-256 of the bytes served.
  // Read from the stored audit rows of this organisation's own workspace (another organisation's claim is not here).
  const readsLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'The audit trail was asked for many times. Wait a minute and try again.', code: 'RATE_LIMITED' } });
  r.get('/claims/:claimId/evidence-reads', readsLimiter, (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const account = accountRole(req);
    if (account !== null && NO_CLAIM_BOOK_ACCOUNTS.has(account)) { res.status(403).json({ error: 'Your role cannot read claim audit trails. Claims and investigation roles can.', code: 'ROLE_NOT_ALLOWED' }); return; }
    const claimId = String(req.params.claimId);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(claimId)) { res.status(400).json({ error: 'That claim reference is not valid.', code: 'BAD_CLAIM_REF' }); return; }
    try {
      const store = getStore();
      if (!store.getSnapshot().claims_preview.some((c) => c.claim_id === claimId)) { res.status(404).json({ error: `Claim ${claimId} is not in your organisation's queue.`, code: 'CLAIM_NOT_FOUND' }); return; }
      res.json({ claim_id: claimId, reads: store.evidenceReadsFor(claimId) });
    } catch {
      res.status(503).json({ error: 'The audit trail could not be read from storage just now. Nothing was changed.', code: 'AUDIT_UNAVAILABLE' });
    }
  });
  return r;
}
