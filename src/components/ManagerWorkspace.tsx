import React from 'react';
import {useReviewDecisionStorage,REVIEW_WRITE_BLOCKED} from './useReviewDecisionStorage';
import {useReviewLedgerStorage,LEDGER_SAVE_FAILURE} from './useReviewLedgerStorage';
import ReactDOM from 'react-dom';
import '../manager.css';
import {BUILD_COMMIT} from '../buildInfo';
import {formatZar} from '../utils/format';
import {DecisionForm} from './SixMonthReviewPanel';
import {applyDecisions,OUTCOME_LABELS,type Decision,type Decisions,type SixMonthReview,type SuspiciousClaim} from '../lib/engine/sixMonthReview';
import {insurerKpis,ledgerByMonth,applyLedger,replayLedger,sampleLedgerEvents,EVENT_LABELS,type LedgerEvent,type LedgerEventType} from '../lib/engine/claimLedger';
import type {NavRoute} from '../routes';

// Manager view: five areas, one idea per screen, little text.
// Data is the labelled synthetic six-month book. Decisions and money events share
// browser storage with the Leakage scan screen, so both views show the same state.

type Area='overview'|'claims'|'investigations'|'financial'|'governance';
const AREAS:Array<{id:Area;label:string;hint:string}>=[
 {id:'overview',label:'Overview',hint:'Value at a glance'},
 {id:'claims',label:'Claims Intelligence',hint:'What looks off'},
 {id:'investigations',label:'Investigations',hint:'Decide and hand off'},
 {id:'financial',label:'Recovery and Financial Impact',hint:'Money events'},
 {id:'governance',label:'Governance and Evidence',hint:'Audit and snapshot'},
];
const FILE='synthetic-six-month-claims.csv';
const DKEY='claimtrace-six-month-decisions:'+FILE;
const EKEY='claimtrace-six-month-ledger:'+FILE;
const HKEY='claimtrace-manager-handoffs';
const NOT='Not recorded yet';
const money=(v:number|null)=>v==null?NOT:formatZar(v);
const read=<T,>(k:string,d:T):T=>{try{return JSON.parse(localStorage.getItem(k)||'')as T;}catch{return d;}};
const write=(k:string,v:unknown)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{/* storage unavailable */}};
const tierClass=(t:string)=>t==='High'?'mw-tier mw-high':t==='Medium'?'mw-tier mw-med':'mw-tier mw-low';

type Handoff={claim_ref:string;note:string;at:string};

async function sha256(text:string){
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function save(name:string,text:string,type:string){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(()=>URL.revokeObjectURL(a.href),2000);}
function csvOf(rows:SuspiciousClaim[]){
 const esc=(v:string|number)=>{const s=String(v);return /[",\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;};
 return ['claim_ref,product,status,amount_zar,risk_tier,rules,review_status,decision,reason',...rows.map(s=>[s.claim_ref,s.product,s.status,s.amount_zar,s.risk_tier,s.rules.join('; '),s.review_status,s.decision?OUTCOME_LABELS[s.decision.outcome]:'',s.decision?.rationale??''].map(esc).join(','))].join('\n');
}

function Card({label,value,line,sub,tone}:{label:string;value:string;line:string;sub:string;tone:string}){
 return <div className="mw-card"><div className="mw-card-top"><span>{label}</span><i className={'mw-chip '+tone} aria-hidden="true"/></div><b className="mw-num">{value}</b><hr/><p className="mw-strong">{line}</p><p className="mw-grey">{sub}</p></div>;
}

export function ManagerWorkspace({onNavigate,savedZar,recoveredZar}:{onNavigate:(r:NavRoute)=>void;savedZar?:number;recoveredZar?:number}){
 const[area,setArea]=React.useState<Area>('overview');
 const[base,setBase]=React.useState<SixMonthReview|null>(null);
 const[error,setError]=React.useState('');
 const decisionStore=useReviewDecisionStorage(DKEY);
 const{decisions,decisionError}=decisionStore;
 const ledgerStore=useReviewLedgerStorage(EKEY);
 const{events,storageError}=ledgerStore;
 const reviewBlocked=Boolean(decisionError||storageError);
 const canChange=()=>!decisionStore.isBlocked()&&!ledgerStore.isBlocked();
 const setE=(next:LedgerEvent[])=>canChange()&&ledgerStore.saveEvents(next);
 const[handoffs,setHandoffs]=React.useState<Handoff[]>(()=>read<Handoff[]>(HKEY,[]));
 const[tier,setTier]=React.useState('all');
 const[open,setOpen]=React.useState('');
 const[all,setAll]=React.useState(false);
 const[navOpen,setNavOpen]=React.useState(false);
 React.useEffect(()=>{fetch('/api/leakage/six-month-demo').then(async r=>{const b=await r.json().catch(()=>({}));if(!r.ok)throw Error((b as {error?:string}).error||'api unavailable');setBase((b as {review:SixMonthReview}).review);}).catch(e=>setError('Could not load the sample book: '+(e as Error).message));},[]);
 const setD=(next:Decisions)=>canChange()&&decisionStore.saveDecisions(next);
 const decided=React.useMemo(()=>base?applyDecisions(base,decisions):null,[base,decisions]);
 const ledger=React.useMemo(()=>decided?replayLedger(decided,decisions,events):null,[decided,decisions,events]);
 const r=React.useMemo(()=>decided&&ledger?applyLedger(decided,ledger):null,[decided,ledger]);
 const go=(a:Area)=>{setArea(a);setNavOpen(false);window.scrollTo({top:0});};

 return <div className="mw-app embed">
  <div className="mw-embed-bar">
   <nav className="mw-tabs" aria-label="Manager areas">{AREAS.map(a=><button key={a.id} className={area===a.id?'on':''} aria-current={area===a.id?'page':undefined} onClick={()=>go(a.id)}><span>{a.label}</span>{a.id==='investigations'&&r&&r.awaiting_decision.claims>0&&<em>{r.awaiting_decision.claims}</em>}</button>)}</nav>
   <span className="mw-pill"><i/>SAMPLE · fictional data</span>
  </div>
  <div className="mw-main">
   <main className="mw-content">
    {decisionError&&<p role="alert" data-testid="decision-storage-error">{decisionError}</p>}
    {storageError&&<p role="alert" data-testid="ledger-storage-error">{storageError}</p>}
    {error&&<p role="alert" className="mw-bad">{error}</p>}
    {!r&&!error&&<p className="mw-grey">Loading the sample book...</p>}
    {r&&ledger&&area==='overview'&&<Overview r={r} go={go} savedZar={savedZar} recoveredZar={recoveredZar}/>}
    {r&&area==='claims'&&<Claims onGo={onNavigate} r={r} tier={tier} setTier={setTier} open={open} setOpen={setOpen} all={all} setAll={setAll}/>}
    {r&&area==='investigations'&&<Investigations r={r} decisions={decisions} setD={setD} reviewBlocked={reviewBlocked} handoffs={handoffs} setH={h=>{setHandoffs(h);write(HKEY,h);}}/>}
    {r&&ledger&&decided&&area==='financial'&&<Financial r={r} decided={decided} decisions={decisions} setD={setD} events={events} setE={setE} storageError={decisionError||storageError} ledger={ledger}/>}
    {r&&ledger&&area==='governance'&&<Governance r={r} decisions={decisions} events={events} ledger={ledger} handoffs={handoffs}/>}
   </main>
  </div>
  {r&&ledger&&ReactDOM.createPortal(<BoardSheet r={r} ledger={ledger}/>,document.body)}
 </div>;
}

function Head({kicker,title,line}:{kicker:string;title:string;line:string}){
 return <header className="mw-head"><p className="mw-kicker">{kicker}</p><h1>{title}</h1><p className="mw-grey">{line}</p></header>;
}

function Overview({r,go,savedZar,recoveredZar}:{r:SixMonthReview;go:(a:Area)=>void;savedZar?:number;recoveredZar?:number}){
 const f=r.financial; const ledgerHas=f.payment_prevented_zar!=null||f.bank_reconciled_zar!=null;
 const saved=(f.payment_prevented_zar??0)+(f.bank_reconciled_zar??0);
 const max=Math.max(1,...r.overview.months.map(m=>m.flagged));
 const high=r.suspicious.filter(s=>s.risk_tier==='High').length;
 const ppr=r.overview.ppr;
 return <>
  <Head kicker="SAMPLE BOOK · MAY TO OCT 2026" title="Six-month book" line="Sample book figures. Workspace-wide figures are in the strip above."/>
  <div className="mw-cards">
   <Card label="Under review" value={formatZar(r.awaiting_decision.value_zar)} line={`${r.awaiting_decision.claims} flagged claims`} sub="Waiting for a person. Not a loss." tone="blue"/>
   <Card label="Saved" value={savedZar!=null?formatZar(savedZar):ledgerHas?formatZar(saved):NOT} line="Spend stopped before it happened" sub="Same figure as the Value strip above." tone="green"/>
   <Card label="Recovered" value={recoveredZar!=null?formatZar(recoveredZar):money(f.bank_reconciled_zar)} line="Cash matched to the bank" sub="Same figure as the Value strip above." tone="orange"/>
  </div>
  <p className="mw-strip">Flags are leads, not findings. A person decides every one.</p>
  <div className="mw-split">
   <section className="mw-panel"><h2>Flagged claims by month</h2><p className="mw-grey">Distinct claims with at least one rule</p>
    <div className="mw-bars" role="img" aria-label="Flagged claims by month">{r.overview.months.map(m=><div key={m.month}><span style={{height:`${Math.max(4,Math.round(m.flagged/max*100))}%`}}/><b>{m.flagged}</b><small>{m.month.slice(0,3)}</small></div>)}</div>
   </section>
   <section className="mw-panel"><h2>At a glance</h2><p className="mw-grey">From the sample book</p>
    <ul className="mw-list">
     <li><span>Flagged claims<small>All tiers</small></span><b>{r.suspicious.length}</b></li>
     <li><span>High risk<small>Score 5 or more</small></span><b>{high}</b></li>
     <li><span>Decisions due<small>Still open</small></span><b>{r.awaiting_decision.claims}</b></li>
     <li><span>Funeral claims past 2 days<small>{ppr?`of ${ppr.open_funeral} open`:'No product column'}</small></span><b data-testid="ppr-past">{ppr?ppr.past_two_business_days:'n/a'}</b></li>
    </ul>
    <button className="mw-btn" onClick={()=>go('investigations')}>Open decisions</button>
   </section>
  </div>
 </>;
}

function Claims({r,tier,setTier,open,setOpen,all,setAll,onGo}:{onGo:(r:NavRoute)=>void;r:SixMonthReview;tier:string;setTier:(t:string)=>void;open:string;setOpen:(s:string)=>void;all:boolean;setAll:(b:boolean)=>void}){
 const list=r.suspicious.filter(s=>tier==='all'||s.risk_tier===tier);
 const shown=all?list:list.slice(0,20);
 return <>
  <Head kicker="CLAIMS INTELLIGENCE" title="What looks off" line={`${r.suspicious.length} flagged of ${r.overview.claims_received.toLocaleString('en-ZA')} claims. Highest risk first.`}/>
  <div className="mw-bar"><label>Risk<select aria-label="Risk tier" value={tier} onChange={e=>{setTier(e.target.value);setAll(false);}}><option value="all">All</option><option>High</option><option>Medium</option><option>Low</option></select></label><span className="mw-grey">{r.suspicious_summary.high} High · {r.suspicious_summary.medium} Medium · {r.suspicious_summary.low} Low</span></div>
  <p className="mw-strip" data-testid="tier-note">How tiers work: each rule that fires adds points. Strong rules (duplicate payment, shared bank account, reused document) add 3, medium rules (early claim, shared identity, beneficiary or cover patterns) add 2, concentration rules add 1. 5 or more is High, 3 to 4 Medium, below 3 Low. A claim held before payout was not paid twice, so it scores lower.</p>
  <ul className="mw-rows">{shown.map(s=><li key={s.claim_ref}>
   <button aria-expanded={open===s.claim_ref} aria-label={`Claim ${s.claim_ref}`} onClick={()=>setOpen(open===s.claim_ref?'':s.claim_ref)}><span className={tierClass(s.risk_tier)}>{s.risk_tier}</span><b>{s.claim_ref}</b><span>{s.product}</span><span>{formatZar(s.amount_zar)}</span><span className="mw-grey">{s.status}</span></button>
   {open===s.claim_ref&&<div className="mw-detail"><p><b>Why:</b> {s.rules.join('; ')}.</p><p><b>Rule out first:</b> {s.limitation}</p><p><b>Next check:</b> {s.recommended_next_step}</p><div className="mw-actions" data-testid="claim-checks"><button className="mw-btn ghost" onClick={()=>onGo('/sim-rica')}>SIM swap and RICA check (sample)</button><button className="mw-btn ghost" onClick={()=>onGo('/map-check')}>Check the address on the map</button><button className="mw-btn ghost" onClick={()=>onGo('/ai-chat')}>Ask the AI team</button><button className="mw-btn ghost" onClick={()=>onGo('/voice')}>Speak a command</button></div><p className="mw-grey">Missing data is not fraud. A person decides every flag.</p></div>}
  </li>)}</ul>
  <p className="mw-grey" data-testid="claims-count">Showing {shown.length} of {list.length}</p>
  {list.length>20&&<button className="mw-btn ghost" onClick={()=>setAll(!all)}>{all?'Show first 20':`Show all ${list.length}`}</button>}
  <Boards r={r}/>
 </>;
}

function Boards({r}:{r:SixMonthReview}){
 const[which,setWhich]=React.useState<'agents'|'parlours'|'doctors'>('agents');
 const[by,setBy]=React.useState<'flagged'|'share'>('flagged');
 const board=r.overview.groups[which];
 const names={agents:'Originators',parlours:'Funeral parlours',doctors:'Certifying doctors'};
 const rows=board?[...board].sort((a,b)=>by==='share'?b.claims-a.claims||b.flagged-a.flagged||a.name.localeCompare(b.name):0).slice(0,8):[];
 const top=board&&by==='flagged'?board.slice(0,8):rows;
 return <section className="mw-panel" data-testid="boards"><h2>Who the claims come through</h2>
  <p className="mw-grey">Counts only. A high number can be a big book or a busy provider. It is a lead to look at, not a finding about a person.</p>
  <div className="mw-bar"><label>Group<select aria-label="Board group" value={which} onChange={e=>setWhich(e.target.value as 'agents')}><option value="agents">Originators</option><option value="parlours">Funeral parlours</option><option value="doctors">Certifying doctors</option></select></label><label>Order by<select aria-label="Board order" value={by} onChange={e=>setBy(e.target.value as 'flagged')}><option value="flagged">Most flagged claims</option><option value="share">Largest share of claims</option></select></label></div>
  {!board?<p className="mw-grey" data-testid="board-empty">This file has no {names[which].toLowerCase()} column, so there is no board.</p>:<div className="mw-scroll"><table className="mw-table" data-testid="board-table"><thead><tr><th>{names[which].replace(/s$/,'')}</th><th>Claims</th><th>Share of claims</th><th>Flagged</th><th>High</th><th>Flagged rate</th></tr></thead><tbody>{top.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.claims}</td><td>{(x.share_of_claims*100).toFixed(1)}%</td><td>{x.flagged}</td><td>{x.high}</td><td>{(x.flagged_rate*100).toFixed(0)}%</td></tr>)}</tbody></table></div>}
  {board&&<p className="mw-grey" data-testid="board-count">Top {top.length} of {board.length}. Groups with few claims can show a high rate by chance.</p>}
 </section>;
}

function Investigations({r,decisions,setD,reviewBlocked,handoffs,setH}:{r:SixMonthReview;decisions:Decisions;setD:(d:Decisions)=>boolean;reviewBlocked:boolean;handoffs:Handoff[];setH:(h:Handoff[])=>void}){
 const queue=r.suspicious.filter(s=>!s.decision);
 const[sel,setSel]=React.useState('');
 const[confirm,setConfirm]=React.useState(false);
 const[note,setNote]=React.useState('');
 const[msg,setMsg]=React.useState('');
 const claim=r.suspicious.find(s=>s.claim_ref===sel)||queue[0];
 return <>
  <Head kicker="INVESTIGATIONS" title="Decide and hand off" line={`${queue.length} waiting. Record what you checked and why.`}/>
  {!claim?<p className="mw-strip">Every flagged claim has a decision.</p>:<div className="mw-split">
   <section className="mw-panel"><h2>Queue</h2><p className="mw-grey">High risk first</p>
    <ul className="mw-rows compact">{queue.slice(0,12).map(s=><li key={s.claim_ref}><button className={claim.claim_ref===s.claim_ref?'on':''} aria-label={`Open ${s.claim_ref}`} onClick={()=>{setSel(s.claim_ref);setConfirm(false);setMsg('');}}><span className={tierClass(s.risk_tier)}>{s.risk_tier}</span><b>{s.claim_ref}</b><span>{formatZar(s.amount_zar)}</span></button></li>)}</ul>
   </section>
   <section className="mw-panel" data-testid="claim-panel"><h2>{claim.claim_ref}</h2><p className="mw-grey">{claim.product} · {formatZar(claim.amount_zar)} · {claim.status}</p>
    <p><b>Why:</b> {claim.rules.join('; ')}.</p><p><b>Rule out first:</b> {claim.limitation}</p>
    <DecisionForm key={claim.claim_ref} claim={claim} disabled={reviewBlocked} onSave={(d:Decision)=>{if(!setD({...decisions,[claim.claim_ref]:d})){setMsg(REVIEW_WRITE_BLOCKED);return false;}setMsg('Decision saved.');return true;}} onClear={()=>{const n={...decisions};delete n[claim.claim_ref];if(!setD(n)){setMsg(REVIEW_WRITE_BLOCKED);return false;}setMsg('Decision cleared.');return true;}}/>
    <div className="mw-handoff"><h3>Hand off for review</h3>
     <label className="mw-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I checked this claim and want a colleague to review it.</label>
     <input aria-label="Note for the colleague" value={note} onChange={e=>setNote(e.target.value)} placeholder="Short note (optional)"/>
     <button className="mw-btn" disabled={!confirm} onClick={()=>{setH([...handoffs,{claim_ref:claim.claim_ref,note:note.trim(),at:new Date().toISOString()}]);setConfirm(false);setNote('');setMsg('Handed off. Nothing was sent outside this browser.');}}>Hand off</button>
    </div>
    {msg&&<p role="status" className={msg===REVIEW_WRITE_BLOCKED?'mw-bad':'mw-ok'} data-testid="inv-msg">{msg}</p>}
   </section>
  </div>}
  {handoffs.length>0&&<section className="mw-panel"><h2>Handed off</h2><ul className="mw-list">{handoffs.map((h,i)=><li key={i}><span>{h.claim_ref}<small>{h.note||'No note'}</small></span><b>{new Date(h.at).toLocaleTimeString('en-ZA')}</b></li>)}</ul></section>}
 </>;
}

function Financial({r,decided,decisions,setD,events,setE,storageError,ledger}:{r:SixMonthReview;decided:SixMonthReview;decisions:Decisions;setD:(d:Decisions)=>boolean;events:LedgerEvent[];setE:(e:LedgerEvent[])=>boolean;storageError:string;ledger:ReturnType<typeof replayLedger>}){
 const f=r.financial;
 const[form,setForm]=React.useState({claim:'',type:'recovery_initiated' as LedgerEventType,amount:'',transaction:'',evidence:'',by:''});
 const[msg,setMsg]=React.useState('');
 const has=ledger.accepted.length>0;
 return <>
  <Head kicker="RECOVERY AND FINANCIAL IMPACT" title="Money events" line="Each step needs proof. A step that would count a rand twice is refused."/>
  <p className="mw-grey">Case-level recovery routes, legal steps and the savings ledger live in <a href="/recovery" style={{color:'var(--ns-accent)',textDecoration:'underline'}}>Recovery</a>.</p>
  <div className="mw-cards four" data-testid="ledger-totals">
   <Card label="Prevented" value={money(f.payment_prevented_zar)} line="Payment held" sub="Not yet paid out" tone="green"/>
   <Card label="Recovery initiated" value={money(f.recovery_initiated_zar)} line="Demand or plan" sub="Not cash yet" tone="blue"/>
   <Card label="Cash received" value={money(f.cash_received_zar)} line="Money in" sub="Not yet bank-matched" tone="orange"/>
   <Card label="Bank reconciled" value={money(f.bank_reconciled_zar)} line="Matched to bank" sub="Counts as saved" tone="green"/>
  </div>
  <p className="mw-strip" data-testid="creditable">Counted as saved: <b>{has?formatZar(ledger.totals.creditable_zar):NOT}</b>. This is prevented plus bank-reconciled only. The stages are never added.</p>
  <section className="mw-panel"><h2>Record a step</h2>
   <form className="mw-form" onSubmit={e=>{e.preventDefault();const ev:LedgerEvent={id:'E-'+Date.now().toString(36)+'-'+events.length,claim_ref:form.claim.trim(),type:form.type,amount_zar:Number(form.amount.replace(/[R\s,]/g,'')),transaction_ref:form.transaction.trim()||undefined,evidence:form.evidence.trim(),recorded_by:form.by.trim(),at:new Date().toISOString()};const t=replayLedger(decided,decisions,[...events,ev]);const bad=t.rejected.find(x=>x.event.id===ev.id);if(bad){setMsg('Refused: '+bad.reason);return;}if(!setE([...events,ev])){setMsg('Refused: '+LEDGER_SAVE_FAILURE);return;}setMsg('Recorded.');setForm({...form,amount:'',transaction:'',evidence:''});}}>
    <label>Claim<input aria-label="Claim reference" list="mw-claims" value={form.claim} onChange={e=>setForm({...form,claim:e.target.value})} placeholder="Decided claim"/></label>
    <datalist id="mw-claims">{r.suspicious.filter(s=>s.decision).map(s=><option key={s.claim_ref} value={s.claim_ref}/>)}</datalist>
    <label>Step<select aria-label="Step" value={form.type} onChange={e=>setForm({...form,type:e.target.value as LedgerEventType})}>{(Object.keys(EVENT_LABELS) as LedgerEventType[]).map(t=><option key={t} value={t}>{EVENT_LABELS[t]}</option>)}</select></label>
    <label>Amount (R)<input aria-label="Amount" inputMode="decimal" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})}/></label>
    <label>Transaction reference<input aria-label="Transaction reference" value={form.transaction} onChange={e=>setForm({...form,transaction:e.target.value})} placeholder="Source namespace:receipt or bank transaction" required={form.type==='cash_received'||form.type==='bank_reconciled'}/></label>
    <label>Proof<input aria-label="Proof" value={form.evidence} onChange={e=>setForm({...form,evidence:e.target.value})} placeholder="Letter, receipt or bank line"/></label>
    <label>By<input aria-label="Recorded by" value={form.by} onChange={e=>setForm({...form,by:e.target.value})}/></label>
    <div className="mw-actions"><button type="submit" disabled={Boolean(storageError)} className="mw-btn">Record</button><button type="button" disabled={Boolean(storageError)} className="mw-btn ghost" onClick={()=>{const s=sampleLedgerEvents(decided,decisions);const own=Object.entries(decisions).filter(([,d])=>!d.rationale.startsWith('SAMPLE')).length;if(!setE([...events.filter(x=>!x.id.startsWith('S-')),...s.events])){setMsg('Refused: '+LEDGER_SAVE_FAILURE);return;}if(!setD({...decisions,...s.decisions})){setMsg('Refused: '+REVIEW_WRITE_BLOCKED);return;}setMsg(`SAMPLE steps loaded: ${Object.keys(s.decisions).length} fictional claims got a SAMPLE decision and steps, labelled SAMPLE in the Decision log. Your own ${own} decision${own===1?'':'s'} ${own===1?'was':'were'} not changed.`);}}>Load SAMPLE steps</button>{events.length>0&&<button type="button" disabled={Boolean(storageError)} className="mw-btn ghost" onClick={()=>{const keep=Object.fromEntries(Object.entries(decisions).filter(([,d])=>!d.rationale.startsWith('SAMPLE')));const dropped=Object.keys(decisions).length-Object.keys(keep).length;const n=events.length;if(!setE([])){setMsg('Refused: '+LEDGER_SAVE_FAILURE);return;}if(!setD(keep)){setMsg('Refused: '+REVIEW_WRITE_BLOCKED);return;}setMsg(`Cleared ${n} recorded step${n===1?'':'s'} and ${dropped} SAMPLE decision${dropped===1?'':'s'}. Your own ${Object.keys(keep).length} decision${Object.keys(keep).length===1?'':'s'} ${Object.keys(keep).length===1?'was':'were'} kept.`);}}>Clear steps and SAMPLE decisions</button>}</div>
   </form>
   {msg&&<p role="status" data-testid="fin-msg" className={msg.startsWith('Refused')?'mw-bad':'mw-ok'}>{msg}</p>}
  </section>
  {ledger.rejected.length>0&&<section className="mw-panel" aria-label="Steps held for review"><h2>Steps held for review</h2><p role="status">These records are excluded from totals, not deleted. Amounts must be positive whole cents; no rounding is applied. Unsupported total precision holds the computed ledger for reconciliation. Review original amounts and transaction references, never guess or clear evidence to make totals fit.</p><ul>{ledger.rejected.map((x,i)=><li key={i}>{x.event.claim_ref} · {x.event.id}: {x.reason}</li>)}</ul></section>}
  <MonthlyKpis decided={decided} ledger={ledger}/>
  {ledger.accepted.length>0&&<section className="mw-panel"><h2>Recorded steps</h2><table className="mw-table" data-testid="event-table"><thead><tr><th>Claim</th><th>Step</th><th>Amount</th><th>Transaction reference</th><th>Proof</th></tr></thead><tbody>{ledger.accepted.map(x=><tr key={x.id}><td>{x.claim_ref}</td><td>{EVENT_LABELS[x.type]}</td><td>{formatZar(x.amount_zar)}</td><td>{x.transaction_ref||'Not supplied'}</td><td>{x.evidence}</td></tr>)}</tbody></table></section>}
 </>;
}


const pct=(x:number|null)=>x==null?'Not recorded yet':(Math.round(x*1000)/10)+'%';
const monthName=(ym:string)=>['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(ym.slice(5,7))-1]+' '+ym.slice(0,4);
function MonthlyKpis({decided,ledger}:{decided:SixMonthReview;ledger:ReturnType<typeof replayLedger>}){
 const CK='claimtrace-review-cost';
 const[cost,setCost]=React.useState(()=>{try{return localStorage.getItem(CK)||''}catch{return ''}});
 const n=cost.trim()===''?null:Number(cost);
 const k=insurerKpis(decided,ledger,n!=null&&Number.isFinite(n)?n:null);
 const rows=ledgerByMonth(ledger.accepted);
 const setC=(v:string)=>{setCost(v);try{localStorage.setItem(CK,v)}catch{}};
 const csv=()=>{const h='month,prevented_zar,recovery_initiated_zar,cash_received_zar,bank_reconciled_zar,counted_as_saved_zar';save('claimtrace-monthly-report-SYNTHETIC.csv',[h,...rows.map(x=>[x.month,x.prevented_zar,x.recovery_initiated_zar,x.cash_received_zar,x.bank_reconciled_zar,x.creditable_zar].join(','))].join('\n'),'text/csv');};
 return <section className="mw-panel" data-testid="kpi-panel"><h2>Insurer KPIs and monthly report</h2>
  <p className="mw-grey">Fictional data. A figure shows "Not recorded yet" until a person has recorded what it needs.</p>
  <ul className="mw-list" data-testid="kpi-list">
   <li><span>Flagged claims decided<small>{k.decided} of {k.flagged}</small></span><b>{pct(k.decision_rate)}</b></li>
   <li><span>False-positive rate<small>Decided as not substantiated, of decided</small></span><b data-testid="kpi-fp">{pct(k.false_positive_rate)}</b></li>
   <li><span>Recovery rate<small>Cash received of recovery started</small></span><b>{pct(k.recovery_rate)}</b></li>
   <li><span>Bank reconciliation<small>Reconciled of cash received</small></span><b>{pct(k.reconciliation_rate)}</b></li>
   <li><span>Cost per rand saved<small>Needs the review cost below</small></span><b data-testid="kpi-cpr">{k.cost_per_rand_saved==null?'Not recorded yet':k.cost_per_rand_saved<0.01?'Less than R 0.01':'R '+k.cost_per_rand_saved.toFixed(2)}</b></li>
   <li><span>Net value after review cost<small>Counted as saved minus cost</small></span><b data-testid="kpi-net">{k.net_value_zar==null?'Not recorded yet':formatZar(k.net_value_zar)}</b></li>
   <li><span>Return on review cost<small>Net value divided by cost</small></span><b data-testid="kpi-roi">{k.roi_ratio==null?'Not recorded yet':k.roi_ratio+' to 1'}</b></li>
  </ul>
  <label className="mw-field">Review cost in rand (you enter this, it is never estimated)<input data-testid="kpi-cost" inputMode="decimal" value={cost} onChange={e=>setC(e.target.value)} placeholder="e.g. 50000"/></label>
  <h3>By month</h3>
  {rows.length===0?<p className="mw-grey" data-testid="monthly-empty">No money steps recorded yet, so there is no monthly report.</p>:<div className="mw-scroll"><table className="mw-table" data-testid="monthly-table"><thead><tr><th>Month</th><th>Prevented</th><th>Recovery started</th><th>Cash received</th><th>Bank reconciled</th><th>Counted as saved</th></tr></thead><tbody>{rows.map(x=><tr key={x.month}><td>{monthName(x.month)}</td><td>{formatZar(x.prevented_zar)}</td><td>{formatZar(x.recovery_initiated_zar)}</td><td>{formatZar(x.cash_received_zar)}</td><td>{formatZar(x.bank_reconciled_zar)}</td><td>{formatZar(x.creditable_zar)}</td></tr>)}</tbody></table></div>}
  <div className="mw-actions"><button disabled={rows.length===0} onClick={csv} data-testid="monthly-csv">Download monthly report (CSV)</button></div>
 </section>;
}
function BoardSheet({r,ledger}:{r:SixMonthReview;ledger:ReturnType<typeof replayLedger>}){
 const o=r.overview, f=r.financial, s=r.suspicious_summary;
 const money=(x:number|null)=>x==null?'Not recorded yet':formatZar(x);
 let cost:number|null=null;try{const c=localStorage.getItem('claimtrace-review-cost');cost=c?Number(c):null;}catch{}
 const k=insurerKpis(r,ledger,cost!=null&&Number.isFinite(cost)?cost:null);
 const months=ledgerByMonth(ledger.accepted);
 return <section className="mw-board-print" data-testid="board-print" aria-hidden="true">
  <div className="mw-print-head"><img src="/claimtrace-logo.png" alt="ClaimTrace logo" data-testid="print-logo" width="40" height="40"/><h1>ClaimTrace board summary</h1></div>
  <p><b>FICTIONAL SAMPLE DATA.</b> {o.period_start} to {o.period_end}. Build {BUILD_COMMIT}. Printed {new Date().toLocaleDateString('en-ZA')}. Flags are leads for a person to check. Nothing here is a finding of fraud.</p>
  <h2>The book</h2>
  <table><tbody>
   <tr><td>Claims received</td><td>{o.claims_received.toLocaleString('en-ZA')}</td></tr>
   <tr><td>Total claim value</td><td>{formatZar(o.total_claim_value_zar)}</td></tr>
   <tr><td>Flagged claims (High / Medium / Low)</td><td>{s.claims} ({s.high} / {s.medium} / {s.low})</td></tr>
   <tr><td>Decisions still open</td><td>{r.awaiting_decision.claims}</td></tr>
   <tr><td>Funeral claims past 2 business days</td><td>{o.ppr?`${o.ppr.past_two_business_days} of ${o.ppr.open_funeral} open`:'Not available'}</td></tr>
  </tbody></table>
  <h2>Money, by stage (never added together)</h2>
  <table><tbody>
   <tr><td>Paid on flagged claims (upper bound, not a loss)</td><td>{formatZar(f.paid_on_flagged_zar)}</td></tr>
   <tr><td>Payment prevented</td><td>{money(f.payment_prevented_zar)}</td></tr>
   <tr><td>Recovery started</td><td>{money(f.recovery_initiated_zar)}</td></tr>
   <tr><td>Cash received</td><td>{money(f.cash_received_zar)}</td></tr>
   <tr><td>Bank reconciled</td><td>{money(f.bank_reconciled_zar)}</td></tr>
   <tr><td>Counted as saved (prevented plus bank reconciled)</td><td>{ledger.accepted.length?formatZar(ledger.totals.creditable_zar):'Not recorded yet'}</td></tr>
  </tbody></table>
  <h2>Insurer KPIs</h2>
  <table><tbody>
   <tr><td>Flagged claims decided</td><td>{k.decided} of {k.flagged}</td></tr>
   <tr><td>False-positive rate</td><td>{pct(k.false_positive_rate)}</td></tr>
   <tr><td>Recovery rate</td><td>{pct(k.recovery_rate)}</td></tr>
   <tr><td>Return on review cost</td><td>{k.roi_ratio==null?'Not recorded yet':k.roi_ratio+' to 1'}</td></tr>
  </tbody></table>
  {months.length>0&&<><h2>By month{months.length>6?' (latest 6)':''}</h2><table><thead><tr><th>Month</th><th>Counted as saved</th></tr></thead><tbody>{months.slice(-6).map(x=><tr key={x.month}><td>{monthName(x.month)}</td><td>{formatZar(x.creditable_zar)}</td></tr>)}</tbody></table></>}
  <p className="mw-print-foot">Fictional insurer. No real claims. Each figure shows "Not recorded yet" until a person records the step behind it.</p>
 </section>;
}

function Governance({r,decisions,events,ledger,handoffs}:{r:SixMonthReview;decisions:Decisions;events:LedgerEvent[];ledger:ReturnType<typeof replayLedger>;handoffs:Handoff[]}){
 const[hash,setHash]=React.useState('');
 const[when,setWhen]=React.useState('');
 const[msg,setMsg]=React.useState('');
 const[all,setAllLog]=React.useState(false);
 const log=Object.entries(decisions);
 const entries=[...log.map(([ref,d])=>({key:'d'+ref,ref,at:d.decided_at,text:`Decision: ${OUTCOME_LABELS[d.outcome]} · ${d.action} · ${d.rationale}`})),...handoffs.map((h,i)=>({key:'h'+i,ref:h.claim_ref,at:h.at,text:`Hand-off for review · ${h.note||'no note'}`}))].sort((a,b)=>b.at.localeCompare(a.at));
 const snapshot=()=>JSON.stringify({file:FILE,label:'SYNTHETIC',build:BUILD_COMMIT,decisions,events:ledger.accepted,rejected_events:ledger.rejected,totals:ledger.totals,handoffs,flagged:r.suspicious.map(s=>({ref:s.claim_ref,tier:s.risk_tier,rules:s.rules}))},null,1);
 return <>
  <Head kicker="GOVERNANCE AND EVIDENCE" title="Audit and snapshot" line="Who decided what, and a fingerprint you can check later."/>
  <div className="mw-split">
   <section className="mw-panel"><h2>Decision log</h2><p className="mw-grey">{log.length} decision{log.length===1?'':'s'} and {handoffs.length} hand-off{handoffs.length===1?'':'s'} in this browser, newest first</p>
    {entries.length===0?<p className="mw-grey">Nothing recorded yet.</p>:<ul className="mw-list" data-testid="decision-log">{entries.slice(0,all?entries.length:15).map(e=><li key={e.key}><span>{e.ref}<small>{e.text}</small></span><b>{new Date(e.at).toLocaleDateString('en-ZA')}</b></li>)}</ul>}
    {entries.length>15&&<button className="mw-btn ghost" onClick={()=>setAllLog(!all)}>{all?'Show 15':`Show all ${entries.length}`}</button>}
    {ledger.rejected.length>0&&<p className="mw-grey">{ledger.rejected.length} step{ledger.rejected.length===1?'':'s'} refused by the ledger rules.</p>}
   </section>
   <section className="mw-panel"><h2>Snapshot</h2><p className="mw-grey">Read-only copy with a SHA-256 fingerprint</p>
    <div className="mw-actions col">
     <button className="mw-btn" onClick={async()=>{const text=snapshot();let h='';try{h=await sha256(text);}catch{setHash('');setMsg('Could not make a fingerprint here: this browser blocks hashing on non-secure pages. Open the https address and try again.');return;}setHash(h);setTimeout(()=>document.querySelector('[data-testid=snapshot-hash]')?.scrollIntoView({block:'nearest',behavior:'smooth'}),50);setWhen(new Date().toLocaleString('en-ZA'));save('claimtrace-snapshot.json',text,'application/json');setMsg(`Downloaded claimtrace-snapshot.json (${text.length.toLocaleString('en-ZA')} characters).`);}}>Create snapshot</button>
     <button className="mw-btn ghost" onClick={()=>{const text=csvOf(r.suspicious);save('flagged-claims.csv',text,'text/csv');setMsg(`Downloaded flagged-claims.csv (${r.suspicious.length} claims).`);}}>Export flagged claims (CSV)</button>
     <button className="mw-btn ghost" data-testid="print-btn" onClick={()=>window.print()}>Print board summary (PDF)</button>
    </div>
    {hash&&<p className="mw-hash" data-testid="snapshot-hash"><strong>Fingerprint</strong>SHA-256 {hash}<small>Made {when}. Keep this with the downloaded file; any change to the file changes the fingerprint.</small></p>}
    {msg&&<p role="status" className="mw-ok" data-testid="gov-msg">{msg}</p>}
   </section>
  </div>
  <p className="mw-strip">Sample data only. Decisions stay in this browser. Nothing is sent to an insurer.</p>
 </>;
}
