import React from 'react';
import { Trash2 } from 'lucide-react';
import type { ClaimPreviewRecord, RoleId } from '../../lib/engine/types';
import { apiFetch } from '../../utils/format';
import { safeErrorText } from '../../lib/friendlyError';
import { storedAuth } from '../../lib/auth/clientAuth';
import { reloadClaimRouting } from '../../lib/routing/useClaimRouting';

// Remove one claim a person added by hand (owner, 20 Dec 2026: a typed-in test claim could not be taken
// out again). Shown only for such a claim, only to a signed-in person whose role may add claims, and only
// after a second, explicit press. The server checks all of it again (DELETE /api/intake/claims/:ref):
// sign-in, role, the person's own workspace, sample-data server only, never a sample-book row, never a
// claim someone has already worked on. It writes the removal to the audit log.

/** Roles that may add, and so remove, a claim by hand. A test keeps this equal to server UPLOAD_ROLES. */
export const REMOVE_CLAIM_ROLES: readonly string[] = ['investigator', 'senior_investigator', 'claims_manager', 'head_of_recoveries', 'insurer_admin'];

/** Stored status of a claim a person put in the queue (server/uploadStore.ts FILE_STATUS). */
const ADDED_BY_PERSON_STATUS = 'UPLOADED_SAMPLE';

/** A claim a person typed in or added from their own file; never ClaimTrace's own sample rows. */
export const isAddedByPerson = (c: Pick<ClaimPreviewRecord, 'status'> & { sample_book?: boolean }) =>
  c.status === ADDED_BY_PERSON_STATUS && c.sample_book !== true;

interface Props {
  claim: ClaimPreviewRecord;
  activeRole: RoleId;
  /** Reload the claims after a removal. */
  onRemoved: () => Promise<void> | void;
  /** Hide on an insurer-data server: removal is refused there. */
  ownData?: boolean;
}

export function RemoveAddedClaim({ claim, activeRole, onRemoved, ownData = false }: Props) {
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => { setConfirming(false); setError(''); }, [claim.claim_id]);
  const role = storedAuth()?.role ?? null;
  if (ownData || !role || !REMOVE_CLAIM_ROLES.includes(role) || !isAddedByPerson(claim)) return null;

  const remove = async () => {
    setBusy(true); setError('');
    try {
      await apiFetch(`/api/intake/claims/${encodeURIComponent(claim.claim_id)}`, activeRole, { method: 'DELETE' });
      setConfirming(false);
      void reloadClaimRouting();
      window.dispatchEvent(new Event('claims-added'));
      await onRemoved();
    } catch (e) {
      setError(safeErrorText(e, 'The claim could not be removed. Nothing was removed.'));
    } finally { setBusy(false); }
  };

  return (
    <div className="ct-remove-claim" data-testid="remove-claim">
      {!confirming ? (
        <button type="button" className="ct-btn ct-btn-quiet" onClick={() => setConfirming(true)} data-testid="remove-claim-btn">
          <Trash2 size={14} aria-hidden="true" /> Remove this claim
        </button>
      ) : (
        <p className="ct-sub" role="group" aria-label={`Remove ${claim.claim_id}`}>
          Remove {claim.claim_id} from your claims queue? It was added by hand. The removal is recorded in the audit log.{' '}
          <button type="button" className="ct-btn ct-btn-primary" disabled={busy} onClick={() => void remove()} data-testid="remove-claim-confirm">{busy ? 'Removing…' : 'Yes, remove it'}</button>{' '}
          <button type="button" className="ct-btn ct-btn-quiet" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </p>
      )}
      {error && <p className="pq-bad" role="alert" data-testid="remove-claim-error">{error}</p>}
    </div>
  );
}
