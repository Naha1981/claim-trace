import React from 'react';
import { Trash2 } from 'lucide-react';
import type { ClaimPreviewRecord, ConsentPolicyInput, RoleId } from '../../lib/engine/types';
import { apiFetch } from '../../utils/format';
import { safeErrorText } from '../../lib/friendlyError';
import { storedAuth } from '../../lib/auth/clientAuth';
import { reloadClaimRouting } from '../../lib/routing/useClaimRouting';
import { REMOVE_CLAIM_ROLES, isAddedByPerson } from './RemoveAddedClaim';

// Withdraw an imported claim and/or the consent policy it created, on an insurer's own data
// (owner, 30 Dec 2026: a wrong import must be undoable by the insurer themselves). The sample-only
// path (RemoveAddedClaim + DELETE /api/intake/claims/:ref) is unchanged; these panels are its
// insurer-data counterpart: same roles, never the sample book, never a claim with recorded work,
// plus a required reason. The server (POST /api/intake/claims/remove-imported) checks all of it
// again and records the removal in the audit log with snapshots of what stood before; the rows
// stop counting at once, the history stays readable.

/** Signed in with a role that may add claims — the same set that may withdraw them. */
const mayRemoveImported = (): boolean => {
  const role = storedAuth()?.role ?? null;
  return role !== null && REMOVE_CLAIM_ROLES.includes(role);
};

interface ClaimPanelProps {
  claim: ClaimPreviewRecord;
  activeRole: RoleId;
  /** Whether a consent policy exists for this claim's policy reference. */
  hasPolicy: boolean;
  /** Other claims linked to the same policy reference. */
  siblingClaimIds: string[];
  onRemoved: () => Promise<void> | void;
}

/** Claim-side removal, from the claim detail on an insurer-data server. */
export function RemoveImportedClaimPanel({ claim, activeRole, hasPolicy, siblingClaimIds, onRemoved }: ClaimPanelProps) {
  const [confirming, setConfirming] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [includePolicy, setIncludePolicy] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => { setConfirming(false); setReason(''); setError(''); setIncludePolicy(true); }, [claim.claim_id]);
  if (!mayRemoveImported() || !isAddedByPerson(claim)) return null;
  const policyCanGo = hasPolicy && siblingClaimIds.length === 0;
  const ready = reason.trim().length >= 4;

  const remove = async () => {
    setBusy(true); setError('');
    try {
      await apiFetch('/api/intake/claims/remove-imported', activeRole, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claim_id: claim.claim_id, remove_policy: policyCanGo && includePolicy, reason: reason.trim() }),
      });
      setConfirming(false);
      void reloadClaimRouting();
      window.dispatchEvent(new Event('claims-added'));
      await onRemoved();
    } catch (e) {
      setError(safeErrorText(e, 'The claim could not be removed. Nothing was removed.'));
    } finally { setBusy(false); }
  };

  return (
    <div className="ct-remove-claim" data-testid="remove-imported-claim">
      {!confirming ? (
        <button type="button" className="ct-btn ct-btn-quiet" onClick={() => setConfirming(true)} data-testid="remove-imported-claim-btn">
          <Trash2 size={14} aria-hidden="true" /> Remove this imported claim
        </button>
      ) : (
        <div role="group" aria-label={`Remove ${claim.claim_id}`}>
          <p className="ct-sub">
            Remove {claim.claim_id} from your queue? It stops counting everywhere at once. The removal, your reason, and what stood on the record before are kept in the audit log.
          </p>
          {hasPolicy ? (
            policyCanGo ? (
              <label className="ct-sub" style={{ display: 'block' }}>
                <input type="checkbox" checked={includePolicy} onChange={(e) => setIncludePolicy(e.target.checked)} /> Also remove its consent policy {claim.policy_ref} — this claim alone created it.
              </label>
            ) : (
              <p className="ct-sub">Its consent policy {claim.policy_ref} also covers {siblingClaimIds.join(', ')}, so the policy stays on file — only this claim is removed.</p>
            )
          ) : (
            <p className="ct-sub">This claim has no consent policy linked to it — only the claim is removed.</p>
          )}
          <label className="ct-sub" style={{ display: 'block' }}>
            Why is this being removed? (recorded in the audit log with your name)
            <textarea className="ct-textarea" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: wrong cover in the file — sum assured should not have been on this row." />
          </label>
          <button type="button" className="ct-btn ct-btn-primary" disabled={busy || !ready} onClick={() => void remove()} data-testid="remove-imported-claim-confirm">{busy ? 'Removing…' : 'Yes, remove it'}</button>{' '}
          <button type="button" className="ct-btn ct-btn-quiet" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      )}
      {error && <p className="pq-bad" role="alert" data-testid="remove-imported-claim-error">{error}</p>}
    </div>
  );
}

interface PolicyPanelProps {
  policy: ConsentPolicyInput;
  /** Claims linked to this policy, when the caller knows them. */
  linkedClaims?: ClaimPreviewRecord[];
  activeRole: RoleId;
  onRemoved: () => Promise<void> | void;
}

/** Policy-side removal, from the Consent review detail: the policy and its imported claims together. */
export function RemoveImportedPolicyPanel({ policy, linkedClaims, activeRole, onRemoved }: PolicyPanelProps) {
  const [confirming, setConfirming] = React.useState(false);
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => { setConfirming(false); setReason(''); setError(''); }, [policy.policy_id]);
  if (!mayRemoveImported() || policy.contact_source !== 'Claims file import') return null;
  const ready = reason.trim().length >= 4;

  const remove = async () => {
    setBusy(true); setError('');
    try {
      await apiFetch('/api/intake/claims/remove-imported', activeRole, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy_id: policy.policy_id, reason: reason.trim() }),
      });
      setConfirming(false);
      void reloadClaimRouting();
      window.dispatchEvent(new Event('claims-added'));
      await onRemoved();
    } catch (e) {
      setError(safeErrorText(e, 'The policy could not be removed. Nothing was removed.'));
    } finally { setBusy(false); }
  };

  return (
    <section className="v2-card v2-pad mt-4" data-testid="remove-imported-policy">
      <strong>Remove this imported policy</strong>
      <p className="v2-muted v2-small mt-1">
        {linkedClaims && linkedClaims.length > 0
          ? <>Linked imported claims: {linkedClaims.map((c) => c.claim_id).join(', ')}. They are removed together with the policy, unless a claim has recorded work — the server checks and refuses rather than losing that record.</>
          : <>The policy and the claims it created are removed together.</>}{' '}
        The row stops counting toward the consent tiles and the exposure total at once; the removal, your reason, and what stood on the record before are kept in the audit log.
      </p>
      {!confirming ? (
        <button type="button" className="v2-btn v2-btn-ghost" onClick={() => setConfirming(true)} data-testid="remove-imported-policy-btn">
          <Trash2 size={14} aria-hidden="true" /> Remove this policy and its claims
        </button>
      ) : (
        <div role="group" aria-label={`Remove ${policy.policy_id}`} className="mt-2">
          <label className="grid gap-1 text-sm">Why is this being removed? (recorded in the audit log with your name)
            <textarea className="v2-input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: wrong cover in the import file — this policy should not be on file." />
          </label>
          <button type="button" className="v2-btn v2-btn-primary mt-2" disabled={busy || !ready} onClick={() => void remove()} data-testid="remove-imported-policy-confirm">{busy ? 'Removing…' : 'Yes, remove it'}</button>{' '}
          <button type="button" className="v2-btn v2-btn-ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      )}
      {error && <p className="v2-error mt-3" role="alert" data-testid="remove-imported-policy-error">{error}</p>}
    </section>
  );
}
