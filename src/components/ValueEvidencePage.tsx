import React from 'react';
import type { NavRoute } from '../routes';
import type { EvidenceItemRecord, LedgerEntryInput, RoleId } from '../lib/engine/types';
import { apiFetch, ROLE_LABELS } from '../utils/format';
import { ValueEvidenceWorkspace, browserScope } from './ValueEvidenceWorkspace';
import { storedAuth } from '../lib/auth/clientAuth';
import { lookingAround } from '../lib/sampleAccess';

type Snapshot = { org_id: string; ledger_entries: LedgerEntryInput[]; evidence_items: EvidenceItemRecord[]; active_actor: { role: RoleId } };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
function snapshot(value: unknown): Snapshot {
  if (!record(value) || typeof value.org_id !== 'string' || !value.org_id.trim() || !record(value.active_actor)
    || typeof value.active_actor.role !== 'string' || !Object.hasOwn(ROLE_LABELS, value.active_actor.role)
    || !Array.isArray(value.ledger_entries) || !value.ledger_entries.every(e => record(e) && typeof e.entry_id === 'string' && typeof e.event_type === 'string' && typeof e.case_ref === 'string')
    || !Array.isArray(value.evidence_items) || !value.evidence_items.every(e => record(e) && typeof e.org_id === 'string' && typeof e.case_ref === 'string' && typeof e.evidence_id === 'string')) throw Error('Incomplete workspace snapshot');
  return value as Snapshot;
}
const readSnapshot = (role: RoleId, signal: AbortSignal): Promise<unknown> => apiFetch('/api/state', role, { cache: 'no-store', signal });

/** Fresh server-scoped read. View role is request context, NEVER a requirement
 * that the authenticated actor impersonate that role. No bootstrap fallback. */
export function ValueEvidencePage({ role, onNavigate, loadSnapshot = readSnapshot, previewOrgId, previewEntries, previewEvidenceItems }: {
  role: RoleId; onNavigate: (route: NavRoute) => void;
  loadSnapshot?: (role: RoleId, signal: AbortSignal) => Promise<unknown>;
  /** Demo Preview only: the synthetic book the bootstrap already showed this visitor.
   *  Used solely when the scoped read cannot complete for a signed-out sample visitor;
   *  a signed-in workspace never falls back to it. */
  previewOrgId?: string;
  previewEntries?: LedgerEntryInput[];
  previewEvidenceItems?: EvidenceItemRecord[];
}) {
  const preview = !storedAuth() && lookingAround();
  const [epoch, setEpoch] = React.useState(0);
  const [result, setResult] = React.useState<{ requestRole: RoleId; epoch: number; scope: string; data?: Snapshot; error?: boolean }>();
  const attempt = React.useRef(0), seenScope = React.useRef(browserScope());
  React.useEffect(() => {
    const reload = () => { attempt.current++; setResult(undefined); setEpoch(n => n + 1); };
    const check = () => { if (browserScope() === null || browserScope() !== seenScope.current) reload(); };
    window.addEventListener('workspace-changed', reload); window.addEventListener('ct-session', reload); window.addEventListener('claimtrace-auth-changed', reload);
    window.addEventListener('storage', check); window.addEventListener('focus', check);
    return () => { window.removeEventListener('workspace-changed', reload); window.removeEventListener('ct-session', reload); window.removeEventListener('claimtrace-auth-changed', reload); window.removeEventListener('storage', check); window.removeEventListener('focus', check); };
  }, []);
  React.useEffect(() => {
    const seq = ++attempt.current, scope = browserScope(), controller = new AbortController();
    seenScope.current = scope; setResult(undefined);
    const current = () => attempt.current === seq && !controller.signal.aborted && scope !== null && browserScope() === scope;
    if (scope === null) setResult({ requestRole: role, epoch, scope: '', error: true });
    else void loadSnapshot(role, controller.signal).then(value => {
      const data = snapshot(value);
      if (current()) setResult({ requestRole: role, epoch, scope, data });
    }).catch(() => { if (current()) setResult({ requestRole: role, epoch, scope, error: true }); });
    return () => { attempt.current++; controller.abort(); };
  }, [role, epoch, loadSnapshot]);
  const current = result?.requestRole === role && result.epoch === epoch && result.scope === browserScope() ? result : undefined;
  if (result?.error && result.requestRole === role && result.epoch === epoch) {
    // Gated Demo Preview: a signed-out sample visitor whose scoped read fails still sees the
    // fictional evidence walkthrough from the synthetic book already on their screen. The
    // draft it downloads stays SYNTHETIC_DRAFT_NOT_RELEASED with NOT_ESTABLISHED verifications.
    // Signed-in workspaces keep the hard stop below — no substitute dossier, ever.
    if (preview) return <><p className="ve-note">Demo Preview — synthetic copies for the worked example. No real outcome is proven here.</p><ValueEvidenceWorkspace preview orgId={previewOrgId ?? previewEvidenceItems?.[0]?.org_id ?? 'sample'} entries={previewEntries ?? []} evidenceItems={previewEvidenceItems ?? []} onNavigate={onNavigate}/></>;
    return <section className="ve-panel"><h2>Workspace read unavailable</h2><p role="alert">The current server-scoped snapshot could not be read completely. No previous-role data or substitute sample dossier is shown.</p><button type="button" className="ve-primary" onClick={() => setEpoch(n => n + 1)}>Retry workspace read</button></section>;
  }
  if (!current?.data) return <p role="status">Reading the current server-authorised workspace. Previous dossiers are unavailable.</p>;
  return <><p className="ve-note">Server actor role: {ROLE_LABELS[current.data.active_actor.role]}. Workspace focus and display roles do not grant permissions.</p><ValueEvidenceWorkspace key={`${role}:${epoch}:${current.data.org_id}`} orgId={current.data.org_id} entries={current.data.ledger_entries} evidenceItems={current.data.evidence_items} onNavigate={onNavigate}/></>;
}
