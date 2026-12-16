// Phase 2 F-11: adding evidence follows the access matrix for signed-in accounts.
// Executive and Finance may look at evidence (summary / limited) but must not add it;
// before this, POST /api/vault/ingest and /api/vault/evidence accepted any signed-in role.
// The capability is the matrix's upload_claim_document (server/rbacMatrix.ts).
import type express from 'express';
import { authUserOf } from './auth';
import { can, isSpecRole } from './rbacMatrix';

export const EVIDENCE_WRITE_REFUSED =
  'Your role can view evidence but not add it. An assessor, claims manager or investigator can add it.';

/** True (and a 403 sent) when a signed-in account's role may not add evidence. */
export function refuseEvidenceWrite(req: express.Request, res: express.Response): boolean {
  const signed = authUserOf(req);
  if (!signed || signed.via !== 'token') return false; // sample desks and visitors keep their existing gates
  const role = signed.user.role;
  if (isSpecRole(role) && can(role, 'upload_claim_document')) return false;
  res.status(403).json({ error: EVIDENCE_WRITE_REFUSED, code: 'FORBIDDEN' });
  return true;
}
