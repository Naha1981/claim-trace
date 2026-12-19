import { displayEvidenceTag, isSimulatedSource } from '../lib/engine/evidenceDisplay';
import { InfoNote } from './Note';
import {useQueueView, QueueControls} from './QueueControls';
import React from 'react';
import { CheckCircle2, RotateCcw, ShieldAlert, ShieldCheck, Plus } from 'lucide-react';
import type {
  EvidenceItemRecord,
  EvidenceTag,
  RoleId,
  VaultVerificationResult,
} from '../lib/engine/types';
import { formatDateTime, apiFetch, shortHash } from '../utils/format';
import { EvidenceIngestion } from './EvidenceIngestion';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';

interface EvidenceVaultViewProps {
  items: EvidenceItemRecord[];
  verification: VaultVerificationResult;
  tamperSimulated: boolean;
  activeRole: RoleId;
  onRefresh: () => Promise<void>;
  /** The signed-in organisation's own claims (CT-UX-006): evidence can only be sealed to one of these. */
  claims: Array<{ claim_id: string }>;
}

/** The claim named in the address (?claim=), when it is one of this organisation's claims. */
function claimFromAddress(ids: string[]): string {
  try {
    const c = new URLSearchParams(window.location.search).get('claim') ?? '';
    return ids.includes(c) ? c : '';
  } catch { return ''; }
}

function newRequestKey(): string {
  try { return crypto.randomUUID(); } catch { return `k-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

const EVIDENCE_TAGS: EvidenceTag[] = [
  'Verified Fact',
  'Documented Allegation',
  'Inference',
  'Hypothesis',
  'Unknown',
];

export const EvidenceVaultView: React.FC<EvidenceVaultViewProps> = ({
  items,
  verification,
  tamperSimulated,
  activeRole,
  onRefresh,
  claims,
}) => {
  const insurerData = useDataMode() === 'insurer';
  const claimIds = React.useMemo(() => claims.map((c) => c.claim_id), [claims]);
  const [caseFilter, setCaseFilter] = React.useState('ALL');
  // CT-UX-006: one claim for the whole page, chosen by the person or taken from the address.
  // No default claim: a sample reference used to be prefilled and evidence was sealed to it.
  const [claimId, setClaimId] = React.useState(() => claimFromAddress(claimIds));
  React.useEffect(() => {
    if (claimId && !claimIds.includes(claimId)) setClaimId('');
    else if (!claimId) { const fromAddress = claimFromAddress(claimIds); if (fromAddress) setClaimId(fromAddress); }
  }, [claimIds, claimId]);
  const [manualKey, setManualKey] = React.useState(newRequestKey);
  const [demoResult, setDemoResult] = React.useState<VaultVerificationResult | null>(null);
  const [title, setTitle] = React.useState('');
  const [summary, setSummary] = React.useState('');
  const [evidenceTag, setEvidenceTag] = React.useState<EvidenceTag | ''>('');
  const [sourceAdapter, setSourceAdapter] = React.useState(
    'Manual Investigator Upload',
  );
  const [formError, setFormError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const downloadOriginal = async (evidenceId: string) => {
    setFormError(null);
    try {
      let accessCode = '';
      try { accessCode = localStorage.getItem('nahashield-access-code') ?? ''; } catch { /* storage unavailable */ }
      const res = await fetch(`/api/vault/evidence/${evidenceId}/original`, {
        headers: {
          'x-nahashield-role': activeRole,
          ...(accessCode ? { 'x-nahashield-access-code': accessCode } : {}),
        },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(friendlyMessage(res.status, data));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dispo = res.headers.get('Content-Disposition') || '';
      const match = dispo.match(/filename="?([^";]+)/);
      a.download = match ? match[1] : 'evidence-original';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFormError(safeErrorText(err, 'Download failed'));
    }
  };
  const [busy, setBusy] = React.useState(false);

  const uniqueCases = React.useMemo(() => {
    const s = new Set(items.map((i) => i.case_ref));
    return ['ALL', ...Array.from(s)];
  }, [items]);

  const visibleItems = React.useMemo(() => {
    const filtered =
      caseFilter === 'ALL'
        ? items
        : items.filter((i) => i.case_ref === caseFilter);
    return [...filtered].reverse();
  }, [items, caseFilter]);

  const evidenceQueue=useQueueView('vault',visibleItems,{filters:{caseFilter},onRestore:f=>setCaseFilter(f.caseFilter||'ALL')});
  async function handleRunVerify() {
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch('/api/vault/verify', activeRole, { method: 'POST' });
      await onRefresh();
    } catch (err) {
      setActionError(safeErrorText(err, 'That did not run. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleSimulateTamper() {
    setBusy(true);
    setActionError(null);
    try {
      // The server runs the demonstration on a disposable copy; the stored vault does not change.
      const res = await apiFetch<{ verification: VaultVerificationResult }>('/api/vault/simulate-tamper', activeRole, {
        method: 'POST',
      });
      setDemoResult(res.verification);
    } catch (err) {
      setActionError(safeErrorText(err, 'That did not run. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    setBusy(true);
    setActionError(null);
    try {
      await apiFetch('/api/vault/restore', activeRole, { method: 'POST' });
      await onRefresh();
    } catch (err) {
      setActionError(safeErrorText(err, 'That did not run. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleAppendEvidence(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!evidenceTag) {
      setFormError(
        'Mandatory Evidence Tag is required (Verified Fact | Documented Allegation | Inference | Hypothesis | Unknown).',
      );
      return;
    }
    if (!title.trim() || !summary.trim()) {
      setFormError('Title and evidentiary summary are required.');
      return;
    }
    if (!claimId || !claimIds.includes(claimId)) {
      setFormError('Choose the claim this evidence belongs to first. Nothing was sealed.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/vault/evidence', activeRole, {
        method: 'POST',
        headers: { 'Idempotency-Key': manualKey },
        body: JSON.stringify({
          case_ref: claimId,
          title,
          content_summary: summary,
          evidence_tag: evidenceTag,
          source_adapter: sourceAdapter,
        }),
      });
      setTitle('');
      setSummary('');
      setEvidenceTag('');
      setManualKey(newRequestKey());
      await onRefresh();
    } catch (err) {
      setFormError(
        safeErrorText(err, 'Failed to append evidence'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Evidence records & chain of custody
          </h2>
          <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">
            Record seals detect changes to bound content and metadata. Retained original downloads are separately SHA-256 checked. This sample store is not a certified legal evidence or WORM service.
          </p></InfoNote>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleRunVerify}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Run Tamper Check
          </button>
          {insurerData ? null : !tamperSimulated ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleSimulateTamper}
              className="px-3.5 py-2 text-xs font-semibold rounded-md border border-red-600/60 bg-red-950/40 text-red-200 hover:bg-red-900/50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Simulate Tamper Attack
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleRestore}
              className="px-3.5 py-2 text-xs font-semibold rounded-md border border-amber-500/60 bg-amber-950/50 text-amber-200 hover:bg-amber-900/50 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Valid Chain
            </button>
          )}
        </div>
      </div>

      {actionError && <p role="alert" data-testid="vault-action-error" className="text-sm text-amber-200 px-1">{actionError}</p>}
      {demoResult && (
        <p role="status" data-testid="vault-demo-result" className="text-sm text-slate-300 px-1">
          Demonstration on a copy: {demoResult.valid ? 'no change detected.' : `change detected at ${demoResult.failed_evidence_id}.`} The stored vault was not changed.
        </p>
      )}

      {/* Live Hash Chain Verification Status Banner */}
      <div
        role="status"
        className={`p-4 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          verification.valid
            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
            : 'bg-red-950/50 border-red-500/60 text-red-200'
        }`}
      >
        <div className="flex items-start gap-3">
          {verification.valid ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="text-sm font-semibold">
              {verification.valid
                ? `All ${verification.checked_count} of ${items.length} records intact`
                : `Change detected - record quarantined (${verification.failed_evidence_id})`}
            </div>
            <div className="text-xs opacity-90 mt-0.5">
              {verification.valid
                ? 'Fingerprints match the chain. Details: every content_hash and prev_chain_hash link matches the cryptographic SHA-256 chain.'
                : verification.reason}
            </div>
            {verification.merkle_root && (
              <div className="text-xs opacity-90 mt-1">
                Merkle root <span className="font-mono break-all">{verification.merkle_root.slice(0, 20)}…</span>, one fingerprint for the whole vault; every record can be checked against that root.
                <details className="mt-1"><summary className="cursor-pointer">Full root</summary><p className="font-mono break-all mt-1">{verification.merkle_root}</p></details>
              </div>
            )}
          </div>
        </div>
        <div className="font-mono text-xs shrink-0">
          Status: {verification.valid ? 'Check passed · not legal admissibility' : 'QUARANTINED'}
        </div>
      </div>

      {/* CT-UX-006: one claim for both forms below. */}
      <div className="rounded-md border border-slate-700 bg-slate-900 p-4 space-y-2" data-testid="vault-claim-picker">
        <label htmlFor="vault-claim" className="block text-sm font-semibold text-slate-100">Claim this evidence belongs to</label>
        <select
          id="vault-claim"
          value={claimId}
          onChange={(e) => setClaimId(e.target.value)}
          className="w-full sm:w-80 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white font-mono"
        >
          <option value="">Choose a claim</option>
          {claimIds.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
        <p className="text-xs text-slate-400">
          {claimIds.length === 0
            ? 'There are no claims in your claims book yet, so nothing can be sealed. Add claims first.'
            : 'Everything you seal on this page goes to this claim only. The server checks it belongs to your organisation.'}
        </p>
      </div>

      {/* Secure Document & Camera Capture Ingestion */}
      <EvidenceIngestion
        activeRole={activeRole}
        tamperSimulated={tamperSimulated}
        claimId={claimId}
        claimIds={claimIds}
        onChooseClaim={setClaimId}
        onIngested={onRefresh}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Append Form */}
        <form
          onSubmit={handleAppendEvidence}
          className="lg:col-span-4 rounded-md bg-[#131C31] border border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="font-display text-base font-semibold text-white">
              Seal New Evidence Item
            </h2>
            <Plus className="w-4 h-4 text-emerald-400" />
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <p className="block text-slate-400 mb-1">Claim</p>
              <p id="ev-case" data-testid="manual-bound-claim" className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white font-mono">
                {claimId || 'Choose a claim above'}
              </p>
            </div>

            <div>
              <label htmlFor="ev-tag" className="block text-slate-400 mb-1">
                Mandatory Evidence Tag (NOT NULL)
              </label>
              <select
                id="ev-tag"
                value={evidenceTag}
                onChange={(e) =>
                  setEvidenceTag(e.target.value as EvidenceTag | '')
                }
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white"
              >
                <option value="">-- Select Evidence Strength --</option>
                {EVIDENCE_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ev-title" className="block text-slate-400 mb-1">
                Document / Signal Title
              </label>
              <input
                id="ev-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Sheriff Return of Service / WinDeed Extract"
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white placeholder:text-slate-500"
              />
            </div>

            <div>
              <label htmlFor="ev-source" className="block text-slate-400 mb-1">
                Source / Adapter Provenance
              </label>
              <input
                id="ev-source"
                value={sourceAdapter}
                onChange={(e) => setSourceAdapter(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white"
              />
            </div>

            <div>
              <label htmlFor="ev-summary" className="block text-slate-400 mb-1">
                Evidentiary Payload Summary
              </label>
              <textarea
                id="ev-summary"
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Objective facts, hash metadata, or documented allegation..."
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white placeholder:text-slate-500"
              />
            </div>
          </div>

          {formError && (
            <div className="p-2.5 rounded bg-red-950/40 border border-red-700/50 text-xs text-red-200">
              {formError}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || tamperSimulated || !claimId}
            className="w-full py-2 px-4 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            Append & Compute SHA-256 Chain
          </button>
        </form>

        {/* Right: Chronological Chain Timeline */}
        <div className="lg:col-span-8 rounded-md bg-[#131C31] border border-slate-800 overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-white">
              Sealed Custody Ledger ({visibleItems.length})
            </h2>
            <div className="flex items-center gap-2">
              <label htmlFor="vault-filter" className="text-xs text-slate-400">
                Case Filter
              </label>
              <select
                id="vault-filter"
                value={caseFilter}
                onChange={(e) => setCaseFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs text-white font-mono"
              >
                {uniqueCases.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <QueueControls label="Evidence" queue={evidenceQueue}/><div className="divide-y divide-slate-800/80">
            {evidenceQueue.rows.map((item) => {
              const isFailedRow =
                !verification.valid &&
                verification.failed_evidence_id === item.evidence_id;

              const tagStyle =
                item.evidence_tag === 'Verified Fact' && isSimulatedSource(item.source_adapter)
                  ? 'border-slate-500 bg-slate-900 text-slate-200'
                  : item.evidence_tag === 'Verified Fact'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : item.evidence_tag === 'Documented Allegation'
                    ? 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                    : item.evidence_tag === 'Inference'
                      ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                      : 'border-slate-700 bg-slate-900 text-slate-300';

              return (
                <div
                  key={item.evidence_id}
                  className={`p-4 space-y-2 ${
                    isFailedRow ? 'bg-red-950/35' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-white">
                        {item.evidence_id}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-emerald-300">
                        {item.case_ref}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[13px] font-medium ${tagStyle}`}
                      >
                        {displayEvidenceTag(item.evidence_tag, item.source_adapter)}
                      </span>
                    </div>
                    <span className="font-mono text-[13px] text-slate-400">
                      {item.created_at.replace('T', ' ').slice(0, 19)}Z
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {item.content_summary}
                  </p>

                  {item.attachment_meta?.media_check && (
                    <div className="rounded-lg border border-slate-700 bg-slate-900 p-3 space-y-1.5" data-testid="media-check">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          item.attachment_meta.media_check.status !== 'checked'
                            ? 'border-slate-600 bg-slate-800 text-slate-300'
                            : item.attachment_meta.media_check.verdict_lead === 'possible_synthetic_lead'
                              ? 'border-amber-700 bg-amber-950 text-amber-300'
                              : 'border-slate-600 bg-slate-800 text-slate-300'
                        }`}>
                          {item.attachment_meta.media_check.status !== 'checked'
                            ? 'Media check did not run'
                            : item.attachment_meta.media_check.verdict_lead === 'possible_synthetic_lead'
                              ? 'Possible synthetic-media signal'
                              : 'No signal found by this check'}
                        </span>
                        {item.attachment_meta.media_check.status === 'checked' && (
                          <span className="text-xs font-mono text-slate-400">
                            score {item.attachment_meta.media_check.score?.toFixed(3)} (threshold {item.attachment_meta.media_check.threshold})
                            {item.attachment_meta.media_check.kind === 'video' && item.attachment_meta.media_check.frames_checked
                              ? ` · ${item.attachment_meta.media_check.flagged_frames ?? 0} of ${item.attachment_meta.media_check.frames_checked} frames flagged`
                              : ''}
                          </span>
                        )}
                      </div>
                      {item.attachment_meta.media_check.flagged_thumbs && item.attachment_meta.media_check.flagged_thumbs.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {item.attachment_meta.media_check.flagged_thumbs.map((thumb, i) => (
                            <img key={i} src={thumb} alt={`Flagged frame ${i + 1}`} className="h-16 rounded border border-amber-800" />
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-slate-400 leading-relaxed">{item.attachment_meta.media_check.note}</p>
                    </div>
                  )}

                  {isFailedRow && (
                    <div className="text-xs font-semibold text-red-300">
                      TAMPER ALERT: {verification.reason}
                    </div>
                  )}

                  <details className="rounded bg-slate-900 p-3 text-sm">
                    <summary className="cursor-pointer">Original provenance and custody history</summary>
                    <dl className="mt-3 space-y-2"><div><dt className="font-semibold">Uploaded by</dt><dd>{item.uploader_id} at <time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></dd></div><div><dt className="font-semibold">Access authority recorded</dt><dd>{item.access_authority || 'Not recorded. Human verification required.'}</dd></div><div><dt className="font-semibold">Original file SHA-256</dt><dd className="break-all">{item.attachment_meta?.binary_sha256 || 'No original file attached. Content-summary hash is not a file hash.'}</dd></div><div><dt className="font-semibold">Content-summary SHA-256</dt><dd className="break-all">{item.sha256_content}</dd></div><div><dt className="font-semibold">Chain SHA-256</dt><dd className="break-all">{item.chain_hash}</dd></div></dl>
                    <h3 className="font-semibold mt-4">Recorded custody events</h3><ol className="list-decimal pl-5 mt-2 space-y-2">{item.custody_log.map((event,index)=><li key={index}>{event.action} by {event.actor} at {event.ts}</li>)}</ol><p className="mt-3">Current chain check: {verification.valid?'stored chain valid':'chain check failed'}. This is not external source verification. Individual read-access history is not complete in this sample. Review source originals before relying on the evidence tag.</p>
                  </details>
                  <div className="pt-1 flex flex-wrap gap-x-6 gap-y-1 text-[13px] font-mono text-slate-400">
                    <span>Source: {item.source_adapter}</span>
                    {item.attachment_meta && (
                      <span>
                        File: {item.attachment_meta.filename} (
                        {shortHash(item.attachment_meta.binary_sha256)})
                      </span>
                    )}
                    {item.original_stored && (
                      <button
                        type="button"
                        onClick={() => void downloadOriginal(item.evidence_id)}
                        className="text-emerald-300 hover:text-emerald-200 underline decoration-dotted"
                      >
                        Download verified original
                      </button>
                    )}
                    <span>Content SHA-256: {shortHash(item.sha256_content)}</span>
                    <span>Prev: {shortHash(item.prev_chain_hash)}</span>
                    <span className="text-slate-200">
                      Chain: {shortHash(item.chain_hash)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
