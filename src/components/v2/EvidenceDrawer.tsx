import React from 'react';
import { Loader2 } from 'lucide-react';
import { fetchFindingEvidence } from '../../lib/routing/useClaimRouting';
import { storedAuth } from '../../lib/auth/clientAuth';
import type { CheckResult } from '../../lib/engine/routing/types';
import type { FindingEvidenceView, EvidenceState } from '../evidence/FindingEvidencePanel';
import { HonestStatus } from './Status';
import { EVIDENCE_RULES, MANUAL_CHECK_LABEL, stateOfCheck, type HonestState, type ManualVerificationRecord } from './model';
import { logCorrection, logManualVerification, sha256Of } from './api';
import type { Dossier, RoutingPerms } from './WorkspaceScreen';

// Screen 08: what was read, what it was compared with, and a person's manual verification.
// The server's evidence answer is shown as it is. A correction is logged next to the reading and
// never changes the original file or the route.

const EV_STATE: Record<EvidenceState, HonestState> = {
  passed: 'pass', mismatch: 'mismatch', needs_review: 'review', missing: 'missing', not_checked: 'not_checked', unavailable: 'unavailable', simulated: 'unavailable',
};

type Row = { field: string; read: string; compared: string; state: HonestState };

export function EvidenceDrawer({ claimRef, check, dossier, perms, onClose, onChanged }: { claimRef: string; check: CheckResult; dossier: Dossier; perms: RoutingPerms; onClose: () => void; onChanged: () => void }) {
  const [ev, setEv] = React.useState<FindingEvidenceView | null>(null);
  const [evNote, setEvNote] = React.useState('');
  const [page, setPage] = React.useState(0);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    let live = true;
    // Other rules are shown from the check itself; asking the server would only answer "not yet".
    if (!EVIDENCE_RULES.includes(check.rule_id)) return () => { live = false; };
    fetchFindingEvidence<FindingEvidenceView>(claimRef, check.rule_id).then((x) => { if (live) setEv(x); }, (e: Error) => { if (live) setEvNote(e.message); });
    return () => { live = false; };
  }, [claimRef, check.rule_id]);
  React.useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const index = dossier.evidence_index ?? [];
  const firstRef = check.evidence[0]?.ref ?? null;
  const fp = index.find((x) => x.ref === firstRef)?.sha256 ?? null;
  const title = ev?.document.evidence_ref ?? check.evidence[0]?.label ?? check.rule_name;

  // Rows from the server's evidence answer when it has one; otherwise from the check itself.
  const rows: Row[] = ev ? [
    ...ev.matches.map((m) => ({ field: `Shared ${m.shared.join(', ') || 'detail'}`, read: claimRef, compared: `${m.policy_ref}${m.claim_ref ? ` (${m.claim_ref})` : ''}`, state: EV_STATE[m.state] })),
    ...ev.verification.map((v) => ({ field: v.check, read: v.detail, compared: v.source, state: EV_STATE[v.status] })),
  ] : [{ field: check.rule_name, read: check.detail, compared: `Rule ${check.rule_id} conditions`, state: stateOfCheck(check) }];
  const fields = ev?.document.extracted_fields ?? [];
  const pages = [...new Set(fields.map((f) => f.page ?? 1))].sort((a, b) => a - b);
  const pageNo = pages[page] ?? 1;
  const pageFields = fields.filter((f) => (f.page ?? 1) === pageNo);
  const canAct = perms.red_act || perms.amber_act;

  return (
    <div className="v2 v2-drawer-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="v2-drawer" role="dialog" aria-modal="true" aria-labelledby="v2-ev-title" data-testid="v2-evidence-drawer">
        <header className="v2-drawer-head v2-card">
          <h2 id="v2-ev-title">Supporting evidence: {title}</h2>
          <span className="v2-muted v2-small">{fp ? `SHA-256 ${fp.slice(0, 4)}…${fp.slice(-4)}` : 'No file fingerprint on record'}{pages.length ? `, ${pages.length} page${pages.length === 1 ? '' : 's'} read` : ''}</span>
          <button ref={closeRef} type="button" className="v2-btn v2-btn-ghost" onClick={onClose}>Close</button>
        </header>
        <div className="v2-drawer-grid">
          <section className="v2-doc-wrap" aria-label="Document">
            <div className="v2-doc">
              {dossier.sample && <p className="v2-doc-stamp">SYNTHETIC SPECIMEN: not a real document</p>}
              <h3>{ev?.document.doc_type ?? 'Evidence on file'}</h3>
              {pageFields.length > 0 ? pageFields.map((f) => (
                <div key={`${f.name}-${f.position}`} className="v2-doc-field"><span>{f.name}{f.page ? `, page ${f.page}` : ''}</span><strong>{f.masked_value}</strong>{f.confidence !== null && <small>Read at {Math.round(f.confidence * 100)}% confidence</small>}</div>
              )) : check.evidence.length > 0 ? check.evidence.filter((e, i, a) => a.findIndex((x) => x.ref === e.ref) === i).map((e) => (
                <div key={e.ref} className="v2-doc-field"><span>{e.label}</span><strong>{e.ref}</strong>{index.find((x) => x.ref === e.ref) && <small>Reference fingerprint {index.find((x) => x.ref === e.ref)!.sha256.slice(0, 12)}…</small>}</div>
              )) : <p className="v2-muted">No document is attached to this finding. It was read from the insurer's claim record.</p>}
              {ev?.document.note && <p className="v2-muted v2-small">{ev.document.note}</p>}
              {!ev && evNote && <p className="v2-muted v2-small">{evNote}</p>}
              <div className="v2-doc-pager">
                <button type="button" className="v2-btn v2-btn-ghost" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>Previous</button>
                <span>Page {pages.length ? page + 1 : 1} of {Math.max(1, pages.length)}</span>
                <button type="button" className="v2-btn v2-btn-ghost" onClick={() => setPage((p) => Math.min(pages.length - 1, p + 1))} disabled={page >= pages.length - 1}>Next</button>
              </div>
            </div>
          </section>
          <section className="v2-card v2-pad v2-compared" aria-labelledby="v2-cmp-h">
            <h3 id="v2-cmp-h">What was read and compared</h3>
            <table className="v2-table">
              <thead><tr><th scope="col">Field</th><th scope="col">Read from record</th><th scope="col">Compared with</th><th scope="col">Result</th><th scope="col">Edit</th></tr></thead>
              <tbody>{rows.map((r, i) => <CompareRow key={i} r={r} claimRef={claimRef} ruleId={check.rule_id} canAct={canAct} onChanged={onChanged} />)}</tbody>
            </table>
            <p className="v2-muted v2-small">Corrections are logged and never change the original file or the route.</p>
            <ManualVerification claimRef={claimRef} ruleId={check.rule_id} canAct={canAct} existing={(dossier.manual_records ?? []).filter((m): m is ManualVerificationRecord => m.kind === 'verification')} onChanged={onChanged} />
          </section>
        </div>
      </div>
    </div>
  );
}

function CompareRow({ r, claimRef, ruleId, canAct, onChanged }: { r: Row; claimRef: string; ruleId: string; canAct: boolean; onChanged: () => void }) {
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [msg, setMsg] = React.useState('');
  return <>
    <tr>
      <td><strong>{r.field}</strong></td><td>{r.read}</td><td>{r.compared}</td><td><HonestStatus state={r.state} /></td>
      <td><button type="button" className="v2-link" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!canAct} title={canAct ? undefined : 'Needs a claims or investigation role'}>Correct</button></td>
    </tr>
    {open && <tr><td colSpan={5}>
      <form className="v2-inline-form" onSubmit={(e) => { e.preventDefault(); setMsg(''); logCorrection(claimRef, { field: r.field, read_value: r.read.slice(0, 200), corrected_value: value, reason, rule_id: ruleId }).then(() => { setMsg('Correction logged. The original and the route are unchanged.'); setOpen(false); onChanged(); }, (x: Error) => setMsg(x.message)); }}>
        <label className="v2-field"><span>Correct value</span><input required value={value} onChange={(e) => setValue(e.target.value)} /></label>
        <label className="v2-field"><span>Reason (at least 10 characters)</span><input required minLength={10} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <button type="submit" className="v2-btn v2-btn-dark">Log correction</button>
      </form>
    </td></tr>}
    {msg && <tr><td colSpan={5}><p role="status" className="v2-note">{msg}</p></td></tr>}
  </>;
}

function ManualVerification({ claimRef, ruleId, canAct, existing, onChanged }: { claimRef: string; ruleId: string; canAct: boolean; existing: ManualVerificationRecord[]; onChanged: () => void }) {
  const me = storedAuth();
  const [check, setCheck] = React.useState('dha');
  const [outcome, setOutcome] = React.useState('confirmed');
  const [reference, setReference] = React.useState('');
  const [verifier, setVerifier] = React.useState(me?.name || '');
  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [file, setFile] = React.useState<{ name: string; sha: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!file) { setMsg({ ok: false, text: 'Attach the confirmation file first (the letter, email or screenshot from the source).' }); return; }
    setBusy(true);
    try {
      await logManualVerification(claimRef, { check, outcome, reference, verifier_name: verifier, verified_on: date, proof_name: file.name, proof_sha256: file.sha, rule_id: ruleId });
      setMsg({ ok: true, text: 'Verification logged on the audit record. It sits next to the route and does not change it.' });
      setReference(''); setFile(null); onChanged();
    } catch (x) { setMsg({ ok: false, text: (x as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <form className="v2-manual" onSubmit={(e) => void submit(e)} aria-labelledby="v2-mv-h">
      <h3 id="v2-mv-h">Manual verification</h3>
      <p>Attach confirmation from Home Affairs, the bank, the mortuary or the court. A person checked it; ClaimTrace looked nothing up.</p>
      <div className="v2-field-row">
        <label className="v2-field"><span>Source</span>
          <select className="v2-select" value={check} onChange={(e) => setCheck(e.target.value)}>{Object.entries(MANUAL_CHECK_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label className="v2-field"><span>Outcome</span>
          <select className="v2-select" value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="confirmed">Confirmed</option><option value="not_confirmed">Not confirmed</option><option value="inconclusive">Inconclusive</option></select>
        </label>
      </div>
      <label className="v2-field"><span>Reference number</span><input required minLength={2} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
      <div className="v2-field-row">
        <label className="v2-field"><span>Verified by</span><input required minLength={2} value={verifier} onChange={(e) => setVerifier(e.target.value)} /></label>
        <label className="v2-field"><span>Date checked</span><input type="date" required value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <input ref={fileRef} type="file" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setFile({ name: f.name, sha: await sha256Of(await f.arrayBuffer()) }); e.target.value = ''; }} />
      <div className="v2-btn-row">
        <button type="button" className="v2-btn v2-btn-ghost" onClick={() => fileRef.current?.click()} disabled={!canAct}>{file ? `Attached: ${file.name}` : 'Attach confirmation'}</button>
        <button type="submit" className="v2-btn v2-btn-primary" disabled={!canAct || busy}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Log verification</button>
      </div>
      {file && <p className="v2-muted v2-small">File fingerprint {file.sha.slice(7, 19)}… is recorded; keep the file itself in the Evidence vault.</p>}
      {!canAct && <p className="v2-muted v2-small">Logging a verification needs a claims or investigation role.</p>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'v2-note is-green' : 'v2-error'}>{msg.text}</p>}
      {existing.length > 0 && (
        <ul className="v2-timeline">{existing.map((m) => <li key={m.record_id}><strong>{MANUAL_CHECK_LABEL[m.check] ?? m.check}</strong>: {m.outcome.replace('_', ' ')}, reference {m.reference}, by {m.verifier_name} on {m.verified_on}</li>)}</ul>
      )}
    </form>
  );
}
