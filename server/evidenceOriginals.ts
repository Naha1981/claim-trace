import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dataPath } from './dataPaths';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';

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

/**
 * Authenticated, audited download of a retained evidence original. Tenant
 * separation comes from the store the router is wired to: another
 * organisation's evidence id is not in this store, so it answers 404.
 */
export function evidenceOriginalsRoutes(
  getStore: () => NahaShieldStore,
  actor: (req: express.Request) => { role: RoleId; userId: string },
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
        details: { binary_sha256: item.attachment_meta!.binary_sha256 },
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
  return r;
}
