import { InfoNote } from './Note';
import React from 'react';
import '../manager.css';
import * as V from '../lib/engine/valueBoard';
import { formatZar, formatZarExact } from '../utils/format';
import { getSession, can, getToken } from '../lib/engine/tenantAccess';
import { deskToken, roleMaySignOff, roleLabel, signedInRole } from '../lib/auth/roleAccess';
import { csvRow } from '../lib/csvCell';
import { fromRandInput } from '../lib/money';

const COST = 10000;
const TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'board', label: 'Board pack' },
  { id: 'clock', label: 'Deadline clock' },
] as const;
type TabId = typeof TABS[number]['id'];
// A link such as /value-board#ledger opens that tab.
function tabFromHash(): TabId {
  try { const h = window.location.hash.slice(1); return (TABS.find(t => t.id === h)?.id ?? 'summary'); } catch { return 'summary'; }
}
export function ValueBoard() {
  const [es, setEs] = React.useState<V.Entry[]>(V.SAMPLE);
  const [srvMsg, setSrvMsg] = React.useState('');
  const load = React.useCallback(async () => { const t = deskToken(); if (!t) return; const r = await fetch('/api/sample-tenant/ledger', { headers: { Authorization: `Bearer ${t}` } }); if (r.ok) setEs((await r.json()).entries); }, []);
  React.useEffect(() => { void load(); const i = setInterval(() => void load(), 4000); return () => clearInterval(i); }, [load]);
  async function reset() { const r = await fetch('/api/sample-tenant/ledger/reset', { method: 'POST', headers: { Authorization: `Bearer ${deskToken()}` } }); if (r.ok) setEs((await r.json()).entries); }
  async function sign(id: string, kind: 'finance' | 'bank') {
    const r = await fetch('/api/sample-tenant/ledger/sign', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deskToken()}` }, body: JSON.stringify({ id, kind }) });
    const j = await r.json().catch(() => ({})); if (r.ok) { setEs(j.entries); setSrvMsg(''); } else setSrvMsg(j.error || 'Not allowed');
  }
  const [pdfMsg, setPdfMsg] = React.useState(''); const [stmt, setStmt] = React.useState<string[]>([]);
  async function boardPdf() {
    const tk = deskToken(); if (!tk) { setPdfMsg('Sign in first. The server makes the PDF and the Finance statement for your organisation.'); return; }
    const r = await fetch('/api/sample-tenant/board.pdf', { headers: { Authorization: `Bearer ${tk}` } }); if (!r.ok) { setPdfMsg(r.status === 401 ? 'Your role cannot make the board pack. Finance, claims manager and audit roles can.' : 'The board pack did not download. Try again.'); return; }
    const tx = await fetch('/api/sample-tenant/board.txt', { headers: { Authorization: `Bearer ${tk}` } }); if (tx.ok) setStmt((await tx.json()).lines);
    const bl = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = 'claimtrace-board-report.pdf'; a.click(); setPdfMsg(`Board PDF made by the server, ${bl.size} bytes. The Finance statement is below. Finance validates exposure before it is reported.`);
  }
  const [tab, setTabState] = React.useState<TabId>(() => tabFromHash());
  const setTab = (id: TabId) => { setTabState(id); try { window.history.replaceState(window.history.state, '', id === 'summary' ? window.location.pathname : `#${id}`); } catch { /* history unavailable */ } };
  const [lastDoc, setLastDoc] = React.useState('2026-11-27');
  const [today, setToday] = React.useState('2026-11-30');
  // The older /tenant sample sign-in wins when present; otherwise the main role login decides.
  const sess = getSession(); const acct = signedInRole(); const mayApprove = getToken() ? (!!sess && can(sess, 'approve_savings')) : roleMaySignOff(acct);
  const t = V.totals(es);
  const ppr = V.pprStatus(lastDoc, today);
  const missing = es.filter(e => (e.kind === 'saved' || e.kind === 'found' || e.kind === 'recovered') && !V.billable(e));
  const csv = () => { const rows = ['id,claim,kind,class,amount,evidence,sha256_prefix,human_approved,finance_signed,bank_matched,fee', ...es.map(e => csvRow([e.id, e.claim, e.kind, e.cls, e.amount, e.evidence, e.sha, e.humanApproved, e.financeSigned, e.bankMatched, V.fee(e)]))]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' })); a.download = 'claimtrace-value-ledger.csv'; a.click(); };
  const M = ({ id, label, v, note }: { id: string; label: string; v: number; note: string }) => <div className="mw-panel" data-testid={`m-${id}`}><b>{label}</b><p className="mw-num">{formatZar(fromRandInput(v))}</p><small className="mw-grey">{note}</small></div>;
  return <div className="mw-page" data-testid="value-board">
    <h1>Finance sign-off</h1>
    <div className="ct-inline-note mw-grey">Each money type stays on its own line. Only Finance-approved items can be billed.<InfoNote title="How these figures relate"><p>Protected, Saved and Recovered here are the same figures as on the <a href="/executive">Executive board</a>. The other lines are practice entries for the sign-off steps, from a fictional sample ledger.</p><p>Value types are never added together. Flagged exposure is never counted as savings. Recovered cash counts only after it matches a bank line.</p></InfoNote></div>
    <div role="tablist" aria-label="Finance sign-off" className="ct-subtabs">
      {TABS.map(x => <button key={x.id} type="button" role="tab" id={`vb-tab-${x.id}`} aria-controls={`vb-panel-${x.id}`} aria-selected={tab === x.id} className={tab === x.id ? 'is-on' : undefined} onClick={() => setTab(x.id)}>{x.label}</button>)}
    </div>
    <div role="tabpanel" id="vb-panel-summary" aria-labelledby="vb-tab-summary" hidden={tab !== 'summary'}>
    <div className="mw-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8 }}>
      <M id="protected" label="Protected revenue" v={t.protected} note="No fee on its own" />
      <M id="saved" label="Saved revenue" v={t.saved} note="Verified before payout" />
      <M id="found" label="Found revenue" v={t.found} note="Already paid wrongly" />
      <M id="recovered" label="Recovered (bank-reconciled)" v={t.recovered} note={`Unreconciled, not counted: ${formatZar(fromRandInput(t.recoveredUnreconciled))}`} />
      <M id="flagged" label="Flagged exposure" v={t.flagged} note="A lead, never a saving" />
      <M id="cleared" label="Cleared value" v={t.cleared} note="Innocent explanation confirmed" />
      <M id="finance" label="Finance-approved (billable)" v={t.financeApproved} note="Evidence, approval and sign-off present" />
      <M id="fees" label="Fees due" v={t.fees} note="15% of creditable value (A credited 100%, B 50%; C and D 0%)" />
    </div>
    <section className="mw-panel"><h2>ROI</h2><p data-testid="roi">Confirmed value {formatZar(fromRandInput(t.financeApproved))} against platform cost {formatZar(fromRandInput(COST))} (sample) = <b>{V.roi(t.financeApproved, COST).toFixed(1)}x</b>. </p></section>
    <section className="mw-panel" data-testid="verdict"><h2>Did the insurer get what it is paying for?</h2>
      {missing.length === 0 ? <p>Yes for the items shown: every billable value has evidence, a hash, human approval and Finance sign-off, and recovered cash is bank-matched.</p> : <p>The insurer would not pay for this yet. Missing: {missing.map(m => `${m.id} (${!m.financeSigned ? 'Finance sign-off' : 'bank match'})`).join(', ')}.</p>}
    </section>
    </div>
    <div role="tabpanel" id="vb-panel-ledger" aria-labelledby="vb-tab-ledger" hidden={tab !== 'ledger'}>
    <section className="mw-panel" aria-label="Ledger">
      <table className="mw-table" data-testid="ledger"><thead><tr><th>Id</th><th>Claim</th><th>Type</th><th>Class</th><th>Amount</th><th>Evidence and hash</th><th>Human</th><th>Finance</th><th>Bank</th><th>Fee</th><th></th></tr></thead><tbody>{es.map(e => <tr key={e.id}><td>{e.id}</td><td>{e.claim}</td><td>{e.kind}</td><td>{e.cls}</td><td>{formatZarExact(fromRandInput(e.amount))}</td><td>{e.evidence} <code>{e.sha}</code></td><td>{e.humanApproved ? 'yes' : 'no'}</td><td>{e.financeSigned ? 'signed by 2' : `${e.signers.length} of 2 signatures`}</td><td>{e.kind === 'recovered' ? (e.bankMatched ? 'matched' : 'not matched') : 'n/a'}</td><td>{formatZarExact(fromRandInput(V.fee(e)))}</td>
        <td>{!e.financeSigned && e.humanApproved && <button className="mw-btn" disabled={!mayApprove} title={mayApprove ? '' : 'Finance or a claims manager signs off'} onClick={() => void sign(e.id, 'finance')}>Finance sign-off {e.id}</button>}{e.kind === 'recovered' && !e.bankMatched && <button className="mw-btn" disabled={!mayApprove} title={mayApprove ? '' : 'Finance or a claims manager signs off'} onClick={() => void sign(e.id, 'bank')}>Match bank line {e.id}</button>}</td></tr>)}</tbody></table>
      {!mayApprove && <div data-testid="signin-needed" className="mw-grey ct-inline-note">{acct ? `View only. As ${roleLabel(acct)} you cannot sign off; Finance or a claims manager does.` : 'Sign in as Finance or a claims manager to sign off.'}<InfoNote title="About sign-off"><p>Sign-off and bank match need a signed-in manager or finance user. Two different people must sign.</p><p>Sign-offs are saved on the server for the tenant, so a second person on another device sees the first signature.</p></InfoNote></div>}
      {srvMsg && <p role="alert">{srvMsg}</p>}
      <p><button className="mw-btn" onClick={csv}>Export CSV</button> {mayApprove && <button className="mw-btn ghost" onClick={() => void reset()}>Reset sample ledger</button>}</p>
    </section>
    </div>
    <div role="tabpanel" id="vb-panel-board" aria-labelledby="vb-tab-board" hidden={tab !== 'board'}>
    <section className="mw-panel" data-testid="board-pack"><h2>Board PDF and Finance statement</h2>
      <p className="mw-grey">Built from this ledger. Exposure is an upper bound until Finance validates it.</p>
      <button className="mw-btn" data-testid="board-pdf-btn" onClick={() => void boardPdf()}>Generate board PDF and Finance statement</button>
      {pdfMsg && <p data-testid="board-pdf-msg">{pdfMsg}</p>}
      {stmt.length > 0 && <pre data-testid="finance-statement" style={{ whiteSpace: 'pre-wrap' }}>{stmt.join('\n')}</pre>}
    </section>
    </div>
    <div role="tabpanel" id="vb-panel-clock" aria-labelledby="vb-tab-clock" hidden={tab !== 'clock'}>
    <section className="mw-panel" data-testid="ppr"><h2>Claim deadline clock (funeral claims)</h2>
      <p>Decide within 2 business days of the last document, or dispute and notify.</p>
      <label>Last document received <input type="date" aria-label="Last document received" value={lastDoc} onChange={e => setLastDoc(e.target.value)} /></label> <label>Today <input type="date" aria-label="Today" value={today} onChange={e => setToday(e.target.value)} /></label>
      <p data-testid="ppr-out">Decision due <b>{ppr.due}</b>: <b>{ppr.state}</b>. Weekends and public holidays are skipped.</p>
      <h3>Holiday examples</h3><table className="mw-table" data-testid="ppr-cases"><caption className="sr-only">Changed-date and holiday-boundary cases (computed live)</caption><thead><tr><th>Last document received</th><th>Why it matters</th><th>Decision due</th></tr></thead><tbody>
        {[['2026-12-15','Day after: 16 Dec is a holiday'],['2026-12-24','25 Dec holiday, 26 Dec holiday and Saturday, 27 Dec Sunday'],['2026-12-31','1 Jan holiday'],['2026-11-27','Friday: weekend skipped'],['2026-11-30','Changed date: a later document restarts the clock']].map(([d,w])=><tr key={d}><td>{d}</td><td>{w}</td><td>{V.pprStatus(d,today).due}</td></tr>)}
      </tbody></table>
      <p className="mw-grey">A later document restarts the clock.</p>
    </section>
    </div>
  </div>;
}
