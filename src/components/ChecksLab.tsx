import { pushLedgerAlert } from '../lib/engine/ledgerAlerts';
import React from 'react';
import '../manager.css';
import * as L from '../lib/engine/lawrenceChecks';
import { formatZarExact } from '../utils/format';
import { getSession, can } from '../lib/engine/tenantAccess';
import { fromRandInput } from '../lib/money';

type Tab = 'scores' | 'bank' | 'classes' | 'ledger';
const TABS: [Tab, string][] = [['scores', 'Risk scores'], ['bank', 'Bank statement forensics'], ['classes', 'Savings classes A, B, C'], ['ledger', 'Savings approval, reversal, freeze']];
const MONTH = '2026-10';

function Score({ s }: { s: L.Scored }) {
  return <section className="mw-panel" data-testid={`score-${s.id}`}>
    <h2>{s.id} <span className="mw-pill" style={{ marginLeft: 8 }}>{s.kind}</span></h2>
    <p className="mw-num">{s.score}/100 <small className="mw-grey">{s.band} · lead for review, not a finding</small></p>
    <table className="mw-table"><thead><tr><th>Rule that fired</th><th>Points</th><th>Evidence</th></tr></thead><tbody>{s.hits.map(h => <tr key={h.rule}><td>{h.rule}</td><td>{h.points}</td><td>{h.evidence_id}</td></tr>)}</tbody></table>
    <h3>Innocent explanations to rule out first</h3><ul>{s.innocent.map(i => <li key={i}>{i}</li>)}</ul>
    <p><b>Human action:</b> {s.human_action}</p>
    <p className="mw-grey">Fixed rules on fictional data. Nothing is held, rejected or sent by this screen.</p>
  </section>;
}

function Bank() {
  const [i, setI] = React.useState(0);
  const [file, setFile] = React.useState<{ name: string; sha: string; producer: string; size: number } | null>(null);
  const f = L.checkStatement(L.SAMPLE_STATEMENTS[i]);
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const x = e.target.files?.[0]; if (!x) return; const buf = await x.arrayBuffer();
    const txt = new TextDecoder('latin1').decode(new Uint8Array(buf).slice(0, Math.min(buf.byteLength, 2_000_000)));
    const m = txt.match(/\/Producer\s*\(([^)]{0,80})\)/) || txt.match(/<pdf:Producer>([^<]{0,80})</);
    setFile({ name: x.name, sha: await L.sha256Hex(buf), producer: m ? m[1] : '', size: buf.byteLength });
  }
  return <>
    <section className="mw-panel"><h2>Bank statement forensics (sample)</h2>
      <p className="mw-grey">Four checks: balance math, South African branch code, PDF producer, duplicate file fingerprint. A lead is a reason to look, not a conclusion.</p>
      <div className="mw-bar"><label>Sample statement <select aria-label="Sample statement" value={i} onChange={e => setI(+e.target.value)}>{L.SAMPLE_STATEMENTS.map((s, k) => <option key={s.name} value={k}>{s.name}</option>)}</select></label></div>
      <table className="mw-table" data-testid="bank-findings"><thead><tr><th>Check</th><th>Result</th><th>Detail</th></tr></thead><tbody>{f.map(x => <tr key={x.check}><td>{x.check}</td><td><b>{x.result === 'ok' ? 'Consistent' : x.result === 'lead' ? 'Lead to check' : 'Data gap'}</b></td><td>{x.detail}</td></tr>)}</tbody></table>
      <p className="mw-grey">A data gap is never treated as fraud. A person decides.</p></section>
    <section className="mw-panel"><h2>Check a PDF on this device</h2>
      <p className="mw-grey">The file stays in your browser. It reads the SHA-256 fingerprint and the PDF producer field.</p>
      <input type="file" accept="application/pdf,image/*" aria-label="Choose a file" onChange={onFile} />
      {file && <p data-testid="file-result"><b>{file.name}</b> ({file.size.toLocaleString('en-ZA')} bytes)<br />SHA-256 {file.sha}<br />Producer: {file.producer || 'not recorded (data gap)'}{file.producer && L.EDITORS.test(file.producer) ? '. This is an editing tool; customers often re-save files, so it proves nothing alone.' : ''}</p>}
    </section></>;
}

function Classes() {
  const t = L.classTotals(L.SAMPLE_CANDS);
  return <section className="mw-panel"><h2>Savings classes (sample)</h2>
    <p className="mw-grey">Fee is 15% of creditable value: A is credited at 100% (fee 15% of gross), B at 50% (fee 7.5% of gross), C and D earn nothing. Money still only flagged earns nothing. The same claim is never counted twice.</p>
    <table className="mw-table" data-testid="class-table"><thead><tr><th>Item</th><th>Claim</th><th>Amount</th><th>Class</th><th>Why</th><th>Fee</th></tr></thead><tbody>{t.rows.map(r => <tr key={r.id}><td>{r.label}</td><td>{r.claim_ref}</td><td>{formatZarExact(fromRandInput(r.amount))}</td><td><b>{r.duplicate_of_earlier_row ? 'Not counted' : r.cls}</b></td><td>{r.duplicate_of_earlier_row ? 'Same claim as an earlier row.' : r.why}</td><td>{formatZarExact(fromRandInput(r.fee))}</td></tr>)}</tbody></table>
    <ul data-testid="class-totals"><li>Exposure counted once: {formatZarExact(fromRandInput(t.exposure))}</li><li>Class A: {formatZarExact(fromRandInput(t.class_a))}</li><li>Class B: {formatZarExact(fromRandInput(t.class_b))}</li><li>Class C: {formatZarExact(fromRandInput(t.class_c))}</li><li>Class D: {formatZarExact(fromRandInput(t.class_d))}</li><li><b>Fee (15% of creditable): {formatZarExact(fromRandInput(t.fee))}</b></li></ul>
  </section>;
}

function Ledger() {
  const [l, setL] = React.useState(L.newLedger); const [msg, setMsg] = React.useState('');
  const [amt, setAmt] = React.useState('85000'); const [cls, setCls] = React.useState<L.Cls>('A'); const [who, setWho] = React.useState('Finance Lead (sample)'); const [reason, setReason] = React.useState('');
  const sess = getSession(); const mayApprove = !!sess && can(sess, "approve_savings");
  const run = (fn: () => L.Ledger, ok: string) => { try { setL(fn()); setMsg(ok); if (ok.includes('frozen') || ok.toLowerCase().includes('revers')) pushLedgerAlert(ok); } catch (e: any) { setMsg(({ APPROVER_REQUIRED: 'A named approver is needed.', REASON_REQUIRED: 'Write a reason first.', MONTH_FROZEN: 'This month is frozen. Nothing can change.', ONLY_APPROVED: 'Only an approved entry can be reversed, once.', OPEN_ENTRIES: 'Approve or reject every open entry before freezing.', AMOUNT_POSITIVE: 'Enter an amount above zero.' } as any)[e.message] || e.message); } };
  return <section className="mw-panel"><h2>Savings ledger (sample)</h2>
    <p className="mw-grey">Entries start as drafts. Finance approves or rejects. A reversal adds a new line and never deletes. A frozen month cannot change.</p>
    <div className="mw-form">
      <label>Amount (R)<input aria-label="Amount" value={amt} onChange={e => setAmt(e.target.value)} /></label>
      <label>Class<select aria-label="Class" value={cls} onChange={e => setCls(e.target.value as L.Cls)}>{(['A', 'B', 'C', 'D'] as L.Cls[]).map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Approver<input aria-label="Approver" value={who} onChange={e => setWho(e.target.value)} /></label>
      <label style={{ gridColumn: '1/-1' }}>Reason (for reject or reverse)<input aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)} /></label>
      <div className="mw-actions"><button className="mw-btn" onClick={() => run(() => L.addEntry(l, { id: `E${l.entries.filter(x => !x.reverses).length + 1}`, month: MONTH, label: `Sample saving, class ${cls}`, cls, amount: Number(amt) }), 'Draft entry created.')}>Add draft entry</button>
        <button className="mw-btn ghost" disabled={!mayApprove} title={mayApprove ? '' : 'Sign in at /tenant as a manager or finance user'} onClick={() => { run(() => L.freeze(l, MONTH, who), 'October 2026 frozen. The statement is sealed.'); }}>Freeze October 2026</button></div>
    </div>
    {msg && <p role="alert" data-testid="ledger-msg" style={{ border: "2px solid #b45309", borderRadius: 8, padding: 10, fontWeight: 600 }}>{msg}</p>}
    <table className="mw-table" data-testid="ledger-table"><thead><tr><th>Entry</th><th>Class</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>{l.entries.map(e => <tr key={e.id}><td>{e.label} ({e.id})</td><td>{e.cls}</td><td>{formatZarExact(fromRandInput(e.amount))}</td><td>{e.status}{e.approver ? ` by ${e.approver}` : ''}</td><td>
      {e.status === 'draft' && <button className="mw-btn ghost" onClick={() => run(() => L.setStatus(l, e.id, 'pending'), 'Sent for approval.')}>Request approval</button>}
      {e.status === 'pending' && <><button className="mw-btn ghost" disabled={!mayApprove} title={mayApprove ? '' : 'Sign in at /tenant as a manager or finance user'} onClick={() => run(() => L.setStatus(l, e.id, 'approved', who), 'Approved.')}>Approve</button> <button className="mw-btn ghost" onClick={() => run(() => L.setStatus(l, e.id, 'rejected', undefined, reason), 'Rejected.')}>Reject</button></>}
      {e.status === 'approved' && !e.reverses && <button className="mw-btn ghost" disabled={!mayApprove} title={mayApprove ? '' : 'Sign in at /tenant as a manager or finance user'} onClick={() => run(() => L.reverse(l, e.id, who, reason, MONTH), 'Reversed. A new line records it.')}>Reverse</button>}</td></tr>)}</tbody></table>
    <p data-testid="ledger-total"><b>Fee this month: {formatZarExact(fromRandInput(L.fee(l, MONTH)))}</b>{l.frozen[MONTH] ? ` · frozen by ${l.frozen[MONTH].by}, sealed fee total ${formatZarExact(fromRandInput(l.frozen[MONTH].total))}` : ''}</p>
    <h3>Audit events</h3><ol data-testid="ledger-audit">{l.audit.map(a => <li key={a.n}>{a.action}{a.entry ? ` ${a.entry}` : ''}</li>)}</ol>
  </section>;
}

export function ChecksLab() {
  const [tab, setTab] = React.useState<Tab>('scores');
  return <div className="mw-app embed">
    <header className="mw-head"><p className="mw-kicker">SAMPLE DATA · FICTIONAL</p><h1>Risk scores and forensics</h1><p className="mw-grey">Fixed rules, no AI scoring. Every score is a lead for a person. Missing data is not fraud.</p></header>
    <div className="mw-embed-bar"><nav className="mw-tabs" aria-label="Checks">{TABS.map(([id, label]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}</nav></div>
    <div className="mw-content" style={{ padding: '18px 0' }}>
      {tab === 'scores' && <><Score s={L.scoreClaim()} /><Score s={L.scoreAgent()} /><Score s={L.scoreProvider()} /></>}
      {tab === 'bank' && <Bank />}{tab === 'classes' && <Classes />}{tab === 'ledger' && <Ledger />}
    </div>
  </div>;
}
