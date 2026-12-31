import { displayEvidenceTag, evidenceBindingKind, evidenceBindingLabel, isSimulatedSource } from '../lib/engine/evidenceDisplay';
import { useDataMode } from '../lib/uiSettings';
import { InfoNote } from './Note';
import {useQueueView, QueueControls} from './QueueControls';
import React from 'react';
import { CheckCircle2, RotateCcw, ShieldAlert, ShieldCheck, Plus } from 'lucide-react';
import type {
  ClaimPreviewRecord,
  EvidenceIntegritySweepResult,
  EvidenceItemRecord,
  EvidenceTag,
  RoleId,
  VaultVerificationResult,
} from '../lib/engine/types';
import { formatDateTime, apiFetch, shortHash } from '../utils/format';
import { EvidenceIngestion } from './EvidenceIngestion';
import { ClaimEvidenceVaultDashboard } from './ClaimEvidenceVaultDashboard';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';
import { fakeHash, previewDocuments, SYNTHETIC_WATERMARK, useDemoPreview } from '../lib/demoPreview';

interface EvidenceVaultViewProps {
  items: EvidenceItemRecord[];
  verification: VaultVerificationResult;
  tamperSimulated: boolean;
  activeRole: RoleId;
  onRefresh: () => Promise<void>;
  allowedClaimRefs: string[];
  claimRef?: string;
  claims?: ClaimPreviewRecord[];
  /** Consent policies in this workspace, so policy-linked evidence is labelled as such (CT-UX-006c). */
  consentPolicies?: Array<{ policy_id: string }>;
  onNavigate?: (route: string) => void;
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
  allowedClaimRefs,
  claimRef,
  claims = [],
  consentPolicies = [],
  onNavigate,
}) => {
  const insurerData = useDataMode() === 'insurer';
  // 22 Dec walkthrough (P0 #9): fictional funeral-claim documents for the SYN-CLM sample claims,
  // listed outside the sealed custody ledger so the integrity check above keeps counting only the
  // documents actually stored in this organisation's chain.
  const preview = useDemoPreview();
  const previewDocs = React.useMemo(
    () => (preview ? previewDocuments(allowedClaimRefs) : []).filter((doc) => !claimRef || doc.claim_ref === claimRef),
    [preview, allowedClaimRefs, claimRef],
  );
  // Step 11 folders: closed claim cards first; opening one shows only that claim's documents.
  // A ?claim= deep link opens that claim's folder directly.
  const [openFolder, setOpenFolder] = React.useState<string | null>(claimRef ?? null);
  const [selectedClaim, setSelectedClaim] = React.useState<string | null>(claimRef ?? null);
  React.useEffect(() => {
    setOpenFolder(claimRef ?? null);
    setSelectedClaim(claimRef ?? null);
  }, [claimRef]);
  const activeVaultClaim = selectedClaim ?? openFolder;
  const folderRefs = React.useMemo(() => [...new Set(previewDocs.map((d) => d.claim_ref))], [previewDocs]);
  const openFolderDocs = openFolder ? previewDocs.filter((d) => d.claim_ref === openFolder) : [];
  const showTestTools = import.meta.env?.DEV && new URLSearchParams(window.location.search).get('devTools') === '1';
  const sourceItems = React.useMemo(
    () => insurerData ? items.filter((item) => !isSimulatedSource(item.source_adapter)) : items,
    [items, insurerData],
  );
  // Step 11 (b): in the Demo Preview the sealed ledger shows only funeral-claim sample records
  // and manually added records; other sample adapter records (property traces and the like)
  // stay off this page. The ledger note below says so whenever anything was hidden.
  const ledgerItems = React.useMemo(
    () => (preview ? sourceItems.filter((i) => i.source_adapter === 'Fictional funeral-claim document sample' || /manual/i.test(i.source_adapter)) : sourceItems),
    [preview, sourceItems],
  );
  const demoHiddenCount = preview ? sourceItems.length - ledgerItems.length : 0;
  const emptyOrg = sourceItems.length === 0 && !claimRef;
  const [caseFilter, setCaseFilter] = React.useState(claimRef || 'ALL');
  const [caseRef, setCaseRef] = React.useState(claimRef || '');
  const [showManual, setShowManual] = React.useState(false);
  React.useEffect(() => {
    setCaseFilter(claimRef || 'ALL');
    setCaseRef(claimRef || '');
  }, [claimRef]);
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
  const [integritySweep, setIntegritySweep] = React.useState<EvidenceIntegritySweepResult | null>(null);
  // The badge reflects the last real integrity check, never a fixed pass:
  // before any check it says so plainly; after a check it follows that check
  // (chain + retained originals + examination hashes) in both directions.
  // A sweep stops governing once documents have been sealed after it.
  const sweep = integritySweep;
  const badgeState: 'passed' | 'failed' | 'unchecked' | 'empty' =
    sweep ? (sweep.valid ? 'passed' : 'failed')
    : !verification.valid ? 'failed'
    : verification.checked_count === 0 ? 'empty' : 'unchecked';
  React.useEffect(() => {
    if (sweep && sweep.totals.items_checked !== sourceItems.length) setIntegritySweep(null);
  }, [sweep, sourceItems.length]);

  const uniqueCases = React.useMemo(() => {
    const s = new Set(ledgerItems.map((i) => i.case_ref));
    return ['ALL', ...Array.from(new Set([...s, ...(claimRef ? [claimRef] : [])]))];
  }, [ledgerItems, claimRef]);

  // CT-UX-006c: name each reference's namespace in the filter and on every
  // row, so policy-linked consent evidence and synthetic test evidence are
  // never read as claim evidence. Option values stay the bare references.
  const claimRefSet = React.useMemo(
    () => new Set([...allowedClaimRefs, ...claims.map((c) => c.claim_id)]),
    [allowedClaimRefs, claims],
  );
  const policyRefSet = React.useMemo(
    () => new Set(consentPolicies.map((p) => p.policy_id)),
    [consentPolicies],
  );
  const bindingKindForRef = React.useCallback(
    (ref: string) => evidenceBindingKind({ case_ref: ref }, claimRefSet, policyRefSet),
    [claimRefSet, policyRefSet],
  );

  const visibleItems = React.useMemo(() => {
    const filtered =
      caseFilter === 'ALL'
        ? ledgerItems
        : ledgerItems.filter((i) => i.case_ref === caseFilter);
    return [...filtered].reverse();
  }, [ledgerItems, caseFilter]);

  const evidenceQueue=useQueueView('vault',visibleItems,{filters:{caseFilter},onRestore:f=>setCaseFilter(f.caseFilter||'ALL')});
  async function handleRunVerify() {
    setBusy(true);
    setActionError(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        verification?: VaultVerificationResult;
        integrity_sweep?: EvidenceIntegritySweepResult;
      }>('/api/vault/verify', activeRole, { method: 'POST' });
      if (res?.integrity_sweep) {
        setIntegritySweep(res.integrity_sweep);
      }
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
      await apiFetch('/api/vault/simulate-tamper', activeRole, {
        method: 'POST',
      });
      await onRefresh();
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
    if (!caseRef.trim() || !allowedClaimRefs.includes(caseRef.trim())) {
      setFormError('Select a claim from this insurer workspace before adding evidence.');
      return;
    }
    if (claimRef && caseRef !== claimRef) {
      setFormError('This vault view is locked to the open claim. Reopen the correct claim before adding evidence.');
      return;
    }
    if (!evidenceTag) {
      setFormError(
        'Evidence tag is required (Verified Fact | Documented Allegation | Inference | Hypothesis | Unknown).',
      );
      return;
    }
    if (!title.trim() || !summary.trim()) {
      setFormError('Title and evidentiary summary are required.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/vault/evidence', activeRole, {
        method: 'POST',
        body: JSON.stringify({
          case_ref: caseRef,
          title,
          content_summary: summary,
          evidence_tag: evidenceTag,
          source_adapter: sourceAdapter,
        }),
      });
      setTitle('');
      setSummary('');
      setEvidenceTag('');
      await onRefresh();
    } catch (err) {
      setFormError(
        safeErrorText(err, 'Failed to append evidence'),
      );
    } finally {
      setBusy(false);
    }
  }

  if (claimRef && !allowedClaimRefs.includes(claimRef)) {
    return (
      <section className="ct-card p-6" aria-label="Claim evidence unavailable">
        <h1 className="text-xl font-semibold">Claim not available</h1>
        <p className="mt-2 text-sm text-slate-500">Claim {claimRef} is not in the claims available to this workspace. No evidence list or upload form has been opened.</p>
      </section>
    );
  }

  return (
    <div className="ct-vault space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            Evidence vault
          </h2>
          <InfoNote title="About this"><p className="mt-1.5 leading-relaxed">
            The vault keeps a record when a document is saved and lets your team check whether it has changed. A document check does not prove what it says. This sample vault is not a certified legal archive.
          </p></InfoNote>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            data-testid="vault-run-check"
            onClick={handleRunVerify}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Check document integrity
          </button>
          {showTestTools && !insurerData && (!tamperSimulated ? (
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
          ))}
        </div>
      </div>

      {insurerData && sourceItems.length !== items.length && (
        <p className="text-xs text-slate-400" role="note">Sample and simulated evidence items are hidden in this organisation workspace.</p>
      )}
      {actionError && <p role="alert" data-testid="vault-action-error" className="text-sm text-amber-200 px-1">{actionError}</p>}

      <div
        role="status"
        data-testid="vault-integrity-badge"
        className={`p-4 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          badgeState === 'passed'
            ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
            : badgeState === 'failed'
              ? 'bg-red-950/50 border-red-500/60 text-red-200'
              : 'bg-slate-900/60 border-slate-600/60 text-slate-200'
        }`}
      >
        <div className="flex items-start gap-3">
          {badgeState === 'passed' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : badgeState === 'failed' ? (
            <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          ) : badgeState === 'unchecked' ? (
            <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="text-sm font-semibold">
              {badgeState === 'passed'
                ? (sweep!.totals.items_checked === 0 ? 'No documents sealed yet' : `All ${sweep!.totals.items_checked} documents locked against tampering ✓`)
                : badgeState === 'empty'
                  ? 'No documents sealed yet'
                  : badgeState === 'unchecked'
                    ? 'Documents not yet integrity-checked'
                    : sweep
                      ? `Integrity check failed: ${sweep.mismatches.length} document(s) did not match`
                      : 'A document needs an integrity check'}
            </div>
            <div className="text-xs opacity-90 mt-0.5">
              {badgeState === 'passed'
                ? (sweep!.totals.items_checked === 0 ? 'Nothing has been sealed into this vault yet.' : 'The saved documents match the integrity check.')
                : badgeState === 'empty'
                  ? 'Nothing has been sealed into this vault yet.'
                  : badgeState === 'unchecked'
                    ? 'Run “Check document integrity” to verify each sealed document’s retained original against its sealed hash.'
                    : sweep
                      ? 'One or more sealed documents are missing or changed since sealing. Review the details below before relying on them.'
                      : 'One document did not match its saved integrity check. Review the details before relying on it.'}
            </div>
            {badgeState === 'failed' && sweep && (
              <p className="text-xs mt-1">
                Retained originals: {sweep.totals.originals_verified} verified
                {sweep.totals.originals_missing > 0 ? `, ${sweep.totals.originals_missing} missing` : ''}
                {sweep.totals.originals_mismatched > 0 ? `, ${sweep.totals.originals_mismatched} changed` : ''}.
              </p>
            )}
            {verification.reason && !verification.valid && <p className="text-xs mt-1">{verification.reason}</p>}
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer">Technical integrity proof</summary>
              {verification.merkle_root
                ? <p className="font-mono break-all mt-1">Merkle root: {verification.merkle_root}</p>
                : <p className="mt-1">No Merkle root yet — nothing has been sealed.</p>}
            </details>
          </div>
        </div>
        <div className="font-mono text-xs shrink-0">
          {badgeState === 'passed' ? 'Check passed' : badgeState === 'failed' ? (sweep ? 'Check failed' : 'Needs review') : badgeState === 'empty' ? 'No documents' : 'Not checked yet'}
        </div>
      </div>

      {integritySweep && (
        <div
          data-testid="vault-integrity-sweep"
          role="region"
          aria-label="Hash recalculation check"
          className={`p-4 rounded-md border space-y-2 text-xs ${
            integritySweep.valid
              ? 'bg-slate-900/80 border-emerald-600/40 text-slate-200'
              : 'bg-red-950/50 border-red-500/60 text-red-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-sm text-white">
              {integritySweep.valid
                ? 'Hash recalculation check passed across chain, retained originals, and examination outputs'
                : `${integritySweep.mismatches.length} evidence integrity mismatch(es) detected`}
            </span>
            <span className="font-mono text-slate-400">
              Checked {formatDateTime(integritySweep.checked_at)}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-slate-300">
            <span>Chain entries checked: {integritySweep.totals.items_checked}</span>
            <span>
              Retained originals matched: {integritySweep.totals.originals_verified} of {integritySweep.totals.originals_expected}
            </span>
            <span>
              Examination output hashes: {integritySweep.totals.examination_hashes_checked - integritySweep.totals.examination_hashes_mismatched} of {integritySweep.totals.examination_hashes_checked} matched
            </span>
          </div>
          {integritySweep.mismatches.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-red-200">
              {integritySweep.mismatches.map((m) => (
                <li key={m.evidence_id}>
                  <span className="font-mono font-semibold">{m.evidence_id}</span> ({m.case_ref}): {m.mismatch_reasons.join(' · ')}{m.original_status === 'missing_original' ? ' — retained original missing' : m.original_status === 'hash_mismatch' ? ' — retained original changed' : ''}
                </li>
              ))}
            </ul>
          )}
          <p className="text-slate-400 leading-relaxed">
            Append-only and tamper-evident check — recalculates stored original bytes and examination SHA-256 hashes to detect changes; ordinary server storage is not hardware-immutable.
          </p>
        </div>
      )}

      {/* Per-Claim Evidence Vault: Original Documents & 16-Item Before/After Qualification Proof */}
      {activeVaultClaim ? (
        <ClaimEvidenceVaultDashboard
          claimRef={activeVaultClaim}
          claimRow={claims.find((c) => c.claim_id === activeVaultClaim) ?? null}
          vaultItems={items}
          onNavigate={onNavigate}
          onBackToVault={
            !claimRef
              ? () => {
                  setSelectedClaim(null);
                  setOpenFolder(null);
                }
              : undefined
          }
        />
      ) : (
        allowedClaimRefs.length > 0 && (
          <section
            className="rounded-lg border border-slate-700 bg-slate-900/80 p-4 space-y-3"
            data-testid="vault-claim-selector"
            aria-label="Inspect claim in Evidence Vault"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Inspect a Claim — Original Document Proof &amp; 16-Item Before/After Qualification Checklist
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Select any Red, Amber, Green, or Not-Assessed claim to view side-by-side original document inconsistencies and before-and-after proof across all 16 qualification checks.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="vault-claim-pick" className="sr-only">
                  Select claim to inspect
                </label>
                <select
                  id="vault-claim-pick"
                  data-testid="vault-claim-select"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setSelectedClaim(e.target.value);
                  }}
                  className="bg-slate-950 border border-slate-600 rounded px-3 py-1.5 text-xs text-white font-mono"
                >
                  <option value="">Open claim in Evidence Vault…</option>
                  {allowedClaimRefs.map((ref) => (
                    <option key={ref} value={ref}>
                      {ref}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {preview && allowedClaimRefs.some((r) => r.startsWith('SYN-')) && (
              <div className="rounded border border-amber-500/60 bg-amber-950/40 px-3 py-2.5 space-y-1.5" data-testid="vault-synthetic-example" role="note">
                <p className="text-sm font-semibold text-amber-200">SYNTHETIC DATA – WORKED EXAMPLE</p>
                <p className="text-xs text-amber-100/80">
                  Entirely fictional records, preloaded for visitors — no sign-in needed and no real insurer data is reachable from this page.
                  Open the worked example to see the original record, ClaimTrace extractions, recorded investigator findings and the reconciliation, across all 8 categories and 16 checks.
                </p>
                <button
                  type="button"
                  data-testid="vault-open-synthetic-example"
                  onClick={() => {
                    const worked = allowedClaimRefs.find((r) => r === 'SYN-TL-02') ?? allowedClaimRefs.find((r) => r.startsWith('SYN-TL-'));
                    if (worked) setSelectedClaim(worked);
                  }}
                  className="rounded border border-amber-400 bg-amber-500/20 hover:bg-amber-500/30 px-3 py-1.5 text-xs font-semibold text-amber-100"
                >
                  Open the synthetic worked example →
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {allowedClaimRefs.slice(0, 8).map((ref) => (
                <button
                  key={ref}
                  type="button"
                  data-testid={`vault-quick-claim-${ref}`}
                  onClick={() => setSelectedClaim(ref)}
                  className="rounded border border-slate-600 bg-slate-950/90 hover:border-emerald-500 px-2.5 py-1 text-xs font-mono text-slate-100"
                >
                  {ref} →
                </button>
              ))}
            </div>
          </section>
        )
      )}

      {/* Secure Document & Camera Capture Ingestion */}
      {claimRef && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-3">
          <div>
            <p className="text-sm font-semibold text-emerald-200">Evidence for claim {claimRef}</p>
            <p className="text-xs text-slate-300 mt-1">The claim reference is locked for upload and sealing. Evidence that appears to identify another claim will be rejected before sealing.</p>
          </div>
          <a className="text-sm font-semibold text-emerald-300 underline underline-offset-4" href={`/case-workspace?claim=${encodeURIComponent(claimRef)}`}>Back to this case</a>
        </div>
      )}
      <div id="vault-upload">
      <EvidenceIngestion
        key={claimRef || 'unscoped-vault'}
        activeRole={activeRole}
        tamperSimulated={tamperSimulated}
        defaultCaseRef={caseRef}
        allowedCaseRefs={allowedClaimRefs}
        lockedCaseRef={claimRef || undefined}
        onIngested={onRefresh}
      />
      </div>

      {emptyOrg ? (
        <section className="rounded-md bg-[#131C31] border border-slate-800 p-5 space-y-2" data-testid="vault-empty" aria-label="Empty vault">
          <h2 className="font-display text-base font-semibold text-white">0 documents in this vault</h2>
          <p className="text-sm text-slate-300">Nothing has been sealed yet. Upload the first document above — it is checked, fingerprinted and added to the sealed chain.</p>
          <a href="#vault-upload" className="inline-flex rounded-md bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-sm font-semibold">Upload a document</a>
        </section>
      ) : (<>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-400">Records already sealed appear below.</p>
        <button type="button" data-testid="vault-manual-toggle" aria-expanded={showManual} onClick={() => setShowManual((v) => !v)} className="rounded-md border border-slate-600 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-100">Add record without a file</button>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {showManual && (
        <form
          onSubmit={handleAppendEvidence}
          className="lg:col-span-4 rounded-md bg-[#131C31] border border-slate-800 p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="font-display text-base font-semibold text-white">
              Add a document
            </h2>
            <Plus className="w-4 h-4 text-emerald-400" />
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="ev-case" className="block text-slate-400 mb-1">
                Case / Policy Reference
              </label>
              <select
                id="ev-case"
                value={caseRef}
                disabled={Boolean(claimRef)}
                onChange={(e) => setCaseRef(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white font-mono disabled:opacity-80"
                required
              >
                <option value="">Select a claim…</option>
                {allowedClaimRefs.map((ref) => <option key={ref} value={ref}>{ref}</option>)}
              </select>
              {claimRef && <p className="mt-1 text-xs text-emerald-300">Locked to this case.</p>}
            </div>

            <div>
              <label htmlFor="ev-tag" className="block text-slate-400 mb-1">
                Evidence type / strength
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
                Document name
              </label>
              <input
                id="ev-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., DHA-1663 death report"
                className="w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-white placeholder:text-slate-500"
              />
            </div>

            <div>
              <label htmlFor="ev-source" className="block text-slate-400 mb-1">
                Where did this document come from?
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
                What should the reviewer know?
              </label>
              <textarea
                id="ev-summary"
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Briefly describe the document and any points to check."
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
            disabled={busy || tamperSimulated}
            className="w-full py-2 px-4 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
          >
            Save & lock document
          </button>
        </form>
        )}

        {/* Right: Chronological Chain Timeline */}
        <div className={`${showManual ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-md bg-[#131C31] border border-slate-800 overflow-hidden`}>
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
                disabled={Boolean(claimRef)}
                onChange={(e) => setCaseFilter(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs text-white font-mono disabled:opacity-80"
              >
                {uniqueCases.map((c) => (
                  <option key={c} value={c}>
                    {c === 'ALL' ? 'ALL' : `${evidenceBindingLabel(bindingKindForRef(c))} · ${c}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {demoHiddenCount > 0 && <p className="px-4 pt-2 text-xs text-slate-400" role="note" data-testid="vault-demo-filter-note">Showing funeral-claim and manually added records only — {demoHiddenCount} other sample adapter record{demoHiddenCount === 1 ? '' : 's'} hidden in the Demo Preview.</p>}
          <QueueControls label="Evidence" queue={evidenceQueue}/><div className="divide-y divide-slate-800/80">
            {evidenceQueue.rows.map((item) => {
              const sweepMismatch = integritySweep?.mismatches.find(
                (m) => m.evidence_id === item.evidence_id,
              );
              const isFailedRow =
                (!verification.valid &&
                  verification.failed_evidence_id === item.evidence_id) ||
                Boolean(sweepMismatch);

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
                      <span
                        data-testid="vault-binding-kind"
                        className="px-2 py-0.5 rounded border border-slate-600 bg-slate-900 text-[13px] font-medium text-slate-200"
                      >
                        {evidenceBindingLabel(evidenceBindingKind(item, claimRefSet, policyRefSet))}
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
                      TAMPER ALERT: {sweepMismatch ? sweepMismatch.mismatch_reasons.join(' · ') : verification.reason}
                    </div>
                  )}

                  <details className="rounded bg-slate-900 p-3 text-sm">
                    <summary className="cursor-pointer">Document source and history</summary>
                    <dl className="mt-3 space-y-2">
                      <div>
                        <dt className="font-semibold">Uploaded by</dt>
                        <dd>{item.uploader_id} at <time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></dd>
                      </div>
                      {item.attachment_meta && (
                        <>
                          {(item.attachment_meta.ingested_at || item.attachment_meta.processed_at) && (
                            <div>
                              <dt className="font-semibold">Ingestion and processing timestamps</dt>
                              <dd className="font-mono text-xs text-slate-300">
                                Ingested: {item.attachment_meta.ingested_at ? formatDateTime(item.attachment_meta.ingested_at) : formatDateTime(item.created_at)}
                                {' · '}
                                Processed: {item.attachment_meta.processed_at ? formatDateTime(item.attachment_meta.processed_at) : 'recorded at ingestion'}
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt className="font-semibold">Detected file type and size</dt>
                            <dd className="font-mono text-xs text-slate-300">
                              {item.attachment_meta.detected_mime_type ?? item.attachment_meta.mime_type}
                              {item.attachment_meta.declared_mime_type &&
                              item.attachment_meta.declared_mime_type !== (item.attachment_meta.detected_mime_type ?? item.attachment_meta.mime_type)
                                ? ` (declared: ${item.attachment_meta.declared_mime_type})`
                                : ''}
                              {' · '}
                              {item.attachment_meta.byte_size.toLocaleString('en-US')} bytes
                            </dd>
                          </div>
                          {(item.attachment_meta.processor_software || item.attachment_meta.processor_version) && (
                            <div>
                              <dt className="font-semibold">Processing software and version</dt>
                              <dd className="font-mono text-xs text-slate-300">
                                {item.attachment_meta.processor_software || 'ClaimTrace Evidence Ingestion Engine'}
                                {item.attachment_meta.processor_version ? ` · ${item.attachment_meta.processor_version}` : ''}
                              </dd>
                            </div>
                          )}
                          {(item.attachment_meta.examination_status || item.attachment_meta.examination_summary) && (
                            <div>
                              <dt className="font-semibold">Examination status and results</dt>
                              <dd className="text-xs text-slate-300">
                                <span className="font-mono uppercase">{item.attachment_meta.examination_status || 'completed'}</span>
                                {item.attachment_meta.examination_summary ? ` — ${item.attachment_meta.examination_summary}` : ''}
                              </dd>
                            </div>
                          )}
                          {item.attachment_meta.image_forensics && (
                            <div>
                              <dt className="font-semibold">Image EXIF &amp; container forensics</dt>
                              <dd className="text-xs text-slate-300">
                                {[
                                  `Format: ${item.attachment_meta.image_forensics.container.toUpperCase()}`,
                                  item.attachment_meta.image_forensics.camera_make || item.attachment_meta.image_forensics.camera_model
                                    ? `Camera: ${[item.attachment_meta.image_forensics.camera_make, item.attachment_meta.image_forensics.camera_model].filter(Boolean).join(' ')}`
                                    : null,
                                  item.attachment_meta.image_forensics.captured_at
                                    ? `Captured: ${item.attachment_meta.image_forensics.captured_at}`
                                    : null,
                                  item.attachment_meta.image_forensics.editing_software_detected.length > 0
                                    ? `Editing software trace: ${item.attachment_meta.image_forensics.editing_software_detected.join(', ')}`
                                    : item.attachment_meta.image_forensics.software
                                      ? `Software: ${item.attachment_meta.image_forensics.software}`
                                      : null,
                                  item.attachment_meta.image_forensics.screenshot_markers.length > 0
                                    ? `Screen-capture marker: ${item.attachment_meta.image_forensics.screenshot_markers.join(', ')}`
                                    : null,
                                  item.attachment_meta.image_forensics.metadata_stripped
                                    ? 'EXIF stripped (common after messaging-app re-compression)'
                                    : null,
                                ].filter(Boolean).join(' · ')}
                              </dd>
                            </div>
                          )}
                        </>
                      )}
                      <div>
                        <dt className="font-semibold">Access authority recorded</dt>
                        <dd>{item.access_authority || 'Not recorded. Human verification required.'}</dd>
                      </div>
                    </dl>
                    <details className="mt-3">
                      <summary className="cursor-pointer">Technical integrity proof</summary>
                      <dl className="mt-2 space-y-2">
                        <div>
                          <dt className="font-semibold">Original file SHA-256</dt>
                          <dd className="break-all">{item.attachment_meta?.binary_sha256 || 'No original file attached. Content-summary hash is not a file hash.'}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold">Examination output SHA-256</dt>
                          <dd className="break-all">{item.attachment_meta?.examination_output_sha256 || 'No examination derivative hash recorded on this entry.'}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold">Content-summary SHA-256</dt>
                          <dd className="break-all">{item.sha256_content}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold">Previous chain hash</dt>
                          <dd className="break-all">{item.prev_chain_hash}</dd>
                        </div>
                        <div>
                          <dt className="font-semibold">Chain SHA-256</dt>
                          <dd className="break-all">{item.chain_hash}</dd>
                        </div>
                      </dl>
                    </details>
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
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      </>)}
      {previewDocs.length > 0 && (
        <section className="rounded-md bg-[#131C31] border border-slate-800 p-4 space-y-3" data-testid="vault-preview-docs" aria-label="Fictional documents for the Demo Preview">
          <p className="text-center text-xs font-bold tracking-widest text-emerald-300 border border-dashed border-emerald-600/60 rounded px-2 py-1 m-0" role="note">{SYNTHETIC_WATERMARK}</p>
          {openFolder && openFolderDocs.length > 0 ? (
            <div className="space-y-3">
              <button type="button" data-testid="vault-folder-back" onClick={() => { setOpenFolder(null); setSelectedClaim(null); }} className="rounded-md border border-slate-600 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-slate-100">← Back to Evidence vault</button>
              <div>
                <h2 className="font-display text-base font-semibold text-white">{openFolder} · funeral claim folder ({openFolderDocs.length} documents)</h2>
                <p className="text-xs text-slate-400 mt-1">Synthetic copies for the walkthrough only. They are not in the sealed custody ledger, the integrity check does not cover them, and their hashes are fictional. Source checks (Home Affairs, bank, SAPS) are not connected.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="text-xs text-slate-400 border-b border-slate-700">
                      <th className="py-2 pr-3 font-semibold">Document</th>
                      <th className="py-2 pr-3 font-semibold">Type</th>
                      <th className="py-2 pr-3 font-semibold">Pages</th>
                      <th className="py-2 pr-3 font-semibold">Received</th>
                      <th className="py-2 font-semibold">Proof</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openFolderDocs.map((doc) => (
                      <tr key={doc.doc_id} data-testid={`vault-folder-row-${doc.doc_id}`} className="border-b border-slate-800 align-top">
                        <td className="py-2 pr-3"><span className="font-mono text-xs text-slate-400">{doc.doc_id}</span><br /><span className="font-semibold text-slate-100">{doc.title}</span><span className="block text-xs text-slate-400 mt-0.5">{doc.note}</span></td>
                        <td className="py-2 pr-3 text-slate-300">{doc.kind}</td>
                        <td className="py-2 pr-3 text-slate-300">{doc.pages}</td>
                        <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">{doc.received}</td>
                        <td className="py-2"><details><summary className="cursor-pointer text-xs text-emerald-300">Hash</summary><dl className="mt-1 space-y-1 text-xs"><div><dt className="font-semibold text-slate-300">Content-summary SHA-256 (fictional)</dt><dd className="break-all font-mono">{fakeHash(doc.doc_id + doc.title)}</dd></div><div><dt className="font-semibold text-slate-300">Chain SHA-256 (fictional)</dt><dd className="break-all font-mono">{fakeHash('chain' + doc.doc_id)}</dd></div></dl></details></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white">Fictional funeral-claim folders</h2>
                <p className="text-xs text-slate-400 mt-1">Three sample funeral claims, eight documents each: claim form, Home Affairs forms and death certificate, Smart ID copies, a bank statement under three months old, and a SAPS report. Open a folder to see its documents. These are walkthrough copies only — not in the sealed ledger above, and their hashes are fictional too.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {folderRefs.map((ref) => {
                  const docs = previewDocs.filter((d) => d.claim_ref === ref);
                  return (
                    <button key={ref} type="button" data-testid={`vault-folder-${ref}`} onClick={() => setOpenFolder(ref)} className="text-left rounded-xl border border-slate-700 bg-slate-950 p-4 hover:border-emerald-600 transition-colors" aria-label={`Open documents for ${ref}`}>
                      <span className="block font-mono text-sm font-semibold text-white">{ref}</span>
                      <span className="block text-xs text-slate-300 mt-1">{docs.length} documents · TR4716 funeral claim pack</span>
                      <span className="block text-xs text-emerald-300 mt-2 font-semibold">Open folder →</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
