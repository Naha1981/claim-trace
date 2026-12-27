import React from 'react';
import {flaggedClaimsCsv,REVIEW_CSV_NOTICE} from './reviewCsv';
export {flaggedClaimsCsv} from './reviewCsv';
import {useReviewDecisionStorage,REVIEW_WRITE_BLOCKED} from './useReviewDecisionStorage';
import {useReviewLedgerStorage,LEDGER_SAVE_FAILURE} from './useReviewLedgerStorage';
import {formatZar} from '../utils/format';
import {applyLedger,replayLedger,sampleLedgerEvents,EVENT_LABELS,type LedgerEvent,type LedgerEventType} from '../lib/engine/claimLedger';
import {FrontPageLights} from './FrontPageLights';
import {applyDecisions,reconcileSource,OUTCOME_LABELS,type Decision,type Decisions,type OutcomeId,type SixMonthReview,type SuspiciousClaim,type EarlyClaims} from '../lib/engine/sixMonthReview';
import { cents, fromRandInput } from '../lib/money';

// Six-month claims intelligence review: five sections for a claims manager.
// Everything shown comes from the uploaded or synthetic file. A flag is a lead
// until a person records a decision, which stays in this browser only.

const KEY='claimtrace-six-month-decisions:';
const fmtDate=(d:string|null)=>d?new Date(d+'T00:00:00').toLocaleDateString('en-ZA',{day:'numeric',month:'short',year:'numeric'}):'Not in file';
const money=(v:number|null)=>v==null?'Not recorded yet':formatZar(fromRandInput(v));

function download(name:string,text:string){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));a.download=name;document.body.appendChild(a);a.click();document.body.removeChild(a);setTimeout(()=>URL.revokeObjectURL(a.href),2000);}

const tierClass=(t:string)=>t==='High'?'sm-tier sm-high':t==='Medium'?'sm-tier sm-med':'sm-tier sm-low';

export function DecisionForm({claim,onSave,onClear,disabled=false}:{claim:SuspiciousClaim;onSave:(d:Decision)=>boolean;onClear:()=>boolean;disabled?:boolean}){
 const[outcome,setOutcome]=React.useState<OutcomeId>(claim.decision?.outcome??'possible_fraud_open');
 const[action,setAction]=React.useState<Decision['action']>(claim.decision?.action??'escalate');
 const[why,setWhy]=React.useState(claim.decision?.rationale??'');
 const[err,setErr]=React.useState('');
 return <form className="sm-decide" onSubmit={e=>{e.preventDefault();if(why.trim().length<5){setErr('Add a reason of at least 5 characters before saving. Say what you checked and what you found.');return;}setErr('');if(!onSave({outcome,action,rationale:why.trim(),decided_at:new Date().toISOString()}))setErr(REVIEW_WRITE_BLOCKED);}}>
  <label>Outcome<select aria-label={`Outcome for ${claim.claim_ref}`} value={outcome} onChange={e=>setOutcome(e.target.value as OutcomeId)}>{(Object.keys(OUTCOME_LABELS) as OutcomeId[]).map(o=><option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}</select></label>
  <label>Action<select aria-label={`Action for ${claim.claim_ref}`} value={action} onChange={e=>setAction(e.target.value as Decision['action'])}><option value="accept">Accept the claim</option><option value="reject">Reject the claim</option><option value="escalate">Escalate to investigation</option></select></label>
  <label>Why (required)<textarea aria-label={`Reason for ${claim.claim_ref}`} value={why} onChange={e=>{setWhy(e.target.value);if(err)setErr('');}} rows={2} placeholder="What you checked and what you found"/></label>
  <div className="sm-row"><button type="submit" disabled={disabled} className="network-cta">Save decision</button>{claim.decision&&<button type="button" disabled={disabled} onClick={()=>{if(!onClear())setErr(REVIEW_WRITE_BLOCKED);}}>Clear decision</button>}</div>
  {err&&<p role="alert" className="sm-bad" style={{gridColumn:'1/-1',margin:0}}>{err}</p>}
  {claim.decision&&<small>Saved {new Date(claim.decision.decided_at).toLocaleString('en-ZA')} · this browser only</small>}
 </form>;
}

// Is it working, and is it fair? KPIs against the 48-hour deadline, flag
// rates by province and language, and rules that drift month to month.
export function MonitoringBlock({m}:{m?:SixMonthReview['monitoring']}){
 if(!m)return null;
 const k=m.kpis;const pct=(v:number|null)=>v==null?'Not in file':`${Math.round(v*100)}%`;
 const watch=[...m.fairness.flatMap(f=>f.watch),...(m.drift?.watch??[]).map(w=>`"${w.rule}" ${w.change==='up'?`rose from ${w.earlier_per_100} to ${w.latest_per_100} per 100 claims in ${m.drift!.latest}`:`stopped firing in ${m.drift!.latest}`}. ${w.note}`)];
 return <div className="sm-monitor" data-testid="monitoring">
  <h4>Is it working, and is it fair?</h4>
  <div className="sm-cards">
   <span><b>{k.paid_within_48h==null?'Not in file':`${k.paid_within_48h} of ${k.paid_with_dates}`}</b><small>Paid within 48 hours of documents ({pct(k.paid_within_48h_share)})</small></span>
   <span><b>{k.median_days_to_pay==null?'Not in file':`${k.median_days_to_pay} days`}</b><small>Typical time to pay</small></span>
   <span><b>{k.green_claims.toLocaleString('en-ZA')} of {k.all_claims.toLocaleString('en-ZA')}</b><small>Green: could go straight through ({pct(k.green_share)})</small></span>
   <span><b>{k.honest_delayed?`${k.honest_delayed.claims} · ${formatZar(fromRandInput(k.honest_delayed.value_zar))}`:'Not in file'}</b><small>Green claims still paid after 48 hours</small></span>
  </div>
  {watch.length?<ul className="sm-watch" aria-label="Watch list">{watch.map(w=><li key={w}>{w}</li>)}</ul>:<p className="network-muted">No province or language is flagged far more than the rest, and no rule changed sharply in the latest month.</p>}
  {(m.fairness.length>0||m.drift)&&<details className="network-info"><summary>Flag rates by group and month</summary>
   {m.fairness.map(f=><table key={f.by} className="sm-table"><caption>By {f.by}</caption><thead><tr><th>{f.by}</th><th>Claims</th><th>Flagged</th><th>Red</th><th>Rate</th><th>Against the rest</th></tr></thead><tbody>{f.groups.map(g=><tr key={g.name}><td>{g.name}</td><td>{g.claims}</td><td>{g.flagged}</td><td>{g.red}</td><td>{pct(g.flag_rate)}</td><td>{g.ratio==null?'n/a':`${g.ratio}×`}</td></tr>)}</tbody></table>)}
   {m.drift&&<table className="sm-table"><caption>By month</caption><thead><tr><th>Month</th><th>Claims</th><th>Flagged</th><th>Rate</th></tr></thead><tbody>{m.drift.months.map(x=><tr key={x.month}><td>{x.month}</td><td>{x.claims}</td><td>{x.flagged}</td><td>{pct(x.flag_rate)}</td></tr>)}</tbody></table>}
  </details>}
  {m.notes.length>0&&<p className="network-muted">{m.notes.join(' ')} A gap between groups is a question for a person, not a finding of bias or of fraud.</p>}
 </div>;
}

type ReviewPanelProps={review:SixMonthReview;fileName:string;findingsCount?:number};
// Early claims, split at the waiting period. Rands come from the file only;
// no share of these claims is assumed fraudulent.
export function EarlyClaimsBlock({early}:{early?:EarlyClaims}){
 if(!early)return null;
 const [waiting,later,over,unknown]=early.bands;
 const n=(v:number)=>v.toLocaleString('en-ZA');
 const cell=(m:{count:number;value_zar:number})=>`${n(m.count)} · ${formatZar(fromRandInput(m.value_zar))}`;
 return <div className="sm-early" data-testid="early-claims">
  <h4>Early claims · first 12 months</h4>
  <table className="sm-table"><caption>Policy age at claim</caption><thead><tr><th>Band</th><th>Claims</th><th>Paid</th><th>Pending</th><th>Natural death</th></tr></thead><tbody>
   {[waiting,later].map(b=><tr key={b.band} data-band={b.band}><td>{b.label}</td><td>{n(b.claims)}</td><td>{cell(b.paid)}</td><td>{cell(b.pending)}</td><td>{b.natural_death?cell(b.natural_death):'Not in file'}</td></tr>)}
   <tr data-band="first_year"><td><strong>First year</strong></td><td><strong>{n(early.first_year.claims)}</strong></td><td><strong>{formatZar(fromRandInput(early.first_year.paid_zar))}</strong></td><td><strong>{formatZar(fromRandInput(early.first_year.pending_zar))}</strong></td><td></td></tr>
  </tbody></table>
  <p className="network-muted">{early.note} Over 12 months: {n(over.claims)} claims{unknown.claims?` · policy age unknown: ${n(unknown.claims)}`:''}.</p>
  <details className="network-info"><summary>Why months 1–6 and 7–12</summary><p>{early.rule_basis}</p></details>
 </div>;
}

export function SixMonthReviewPanel(props:ReviewPanelProps){
 // Existing storage is file-name keyed. Remount all associated local state
 // together: never carry another file's events/drafts into a new storage key.
 // This is not a content hash, tenant boundary or same-name source resolver.
 return <FileScopedReviewPanel key={props.fileName} {...props}/>;
}
function FileScopedReviewPanel({review,fileName,findingsCount}:ReviewPanelProps){
 const storeKey=KEY+fileName;
 const decisionStore=useReviewDecisionStorage(storeKey);
 const{decisions,decisionError}=decisionStore;
 const[tier,setTier]=React.useState('all');
 const[showAll,setShowAll]=React.useState(false);
 const[open,setOpen]=React.useState('');
 const[declRows,setDeclRows]=React.useState('');
 const[declTotal,setDeclTotal]=React.useState('');
 const[receipt,setReceipt]=React.useState('');
 const evKey='claimtrace-six-month-ledger:'+fileName;
 const ledgerStore=useReviewLedgerStorage(evKey);
 const{events,storageError}=ledgerStore;
 const reviewBlocked=Boolean(decisionError||storageError);
 const canChange=()=>!decisionStore.isBlocked()&&!ledgerStore.isBlocked();
 const saveEvents=(next:LedgerEvent[])=>canChange()&&ledgerStore.saveEvents(next);
 const[evForm,setEvForm]=React.useState({claim:'',type:'recovery_initiated' as LedgerEventType,amount:'',transaction:'',evidence:'',by:''});
 const[evMsg,setEvMsg]=React.useState('');
 const save=(next:Decisions)=>canChange()&&decisionStore.saveDecisions(next);
 const decided=React.useMemo(()=>applyDecisions(review,decisions),[review,decisions]);
 const ledger=React.useMemo(()=>replayLedger(decided,decisions,events),[decided,decisions,events]);
 const r=React.useMemo(()=>applyLedger(decided,ledger),[decided,ledger]);
 const o=r.overview;
 const rec=React.useMemo(()=>reconcileSource(o.claims_received,o.total_claim_value_zar,{declared_rows:declRows.trim()===''?undefined:Number(declRows),declared_total_zar:declTotal.trim()===''?undefined:Number(declTotal.replace(/[R\s,]/g,''))},o.amount_unknown_rows),[o.claims_received,o.total_claim_value_zar,o.amount_unknown_rows,declRows,declTotal]);
 const list=r.suspicious.filter(s=>tier==='all'||(tier==='amber'?s.risk_tier!=='High':s.risk_tier===tier));
 const shown=showAll?list:list.slice(0,25);
 const maxMonth=Math.max(1,...o.months.map(m=>m.claims));
 const f=r.financial;
 const paidFlaggedValue=Math.round(r.suspicious.filter(x=>x.status==='paid').reduce((a,x)=>a+(x.amount_zar??0),0)*100)/100;
 return <section className="network-box sm-review" id="six-month-review" aria-label="Six-month claims review">
  <header><span className="network-kicker">SIX-MONTH CLAIMS REVIEW</span>
   <h3>What happened in the last {o.months_covered??'?'} months of claims</h3>
   <p className="network-muted"><span className={r.label==='SYNTHETIC'?'sm-badge sm-syn':'sm-badge sm-up'}>{r.label==='SYNTHETIC'?'SYNTHETIC · fictional data':'UPLOADED · not verified by anyone'}</span> {fileName} · analysed in memory · leads for a person to decide, never findings</p></header>

  {decisionError&&<p role="alert" data-testid="decision-storage-error">{decisionError}</p>}
  {storageError&&<p role="alert" data-testid="ledger-storage-error">{storageError}</p>}
  <FrontPageLights review={r} fileName={fileName} onPick={l=>{if(l==='green')return;setTier(l==='red'?'High':'amber');setShowAll(false);document.getElementById('sm-flagged')?.scrollIntoView({behavior:'smooth',block:'start'});}}/>
  <h4>1. Portfolio overview</h4>
  <div className="sm-cards">
   <span><b>{fmtDate(o.period_start)} to {fmtDate(o.period_end)}</b><small>Period in file</small></span>
   <span><b>{o.claims_received.toLocaleString('en-ZA')}</b><small>Claims received</small></span>
   <span><b>{formatZar(fromRandInput(o.total_claim_value_zar))}</b><small>Known amount total</small></span>
   <span><b>{o.paid.count.toLocaleString('en-ZA')} · {formatZar(fromRandInput(o.paid.value_zar))}</b><small>Paid</small></span>
   <span><b>{o.rejected.count.toLocaleString('en-ZA')} · {formatZar(fromRandInput(o.rejected.value_zar))}</b><small>Rejected</small></span>
   <span><b>{o.unknown ? `${o.unknown.count.toLocaleString('en-ZA')} · ${formatZar(fromRandInput(o.unknown.value_zar))}` : 'Not recorded in this review'}</b><small>Unknown payment status · not paid or pending</small></span>
   <span><b>{o.pending.count.toLocaleString('en-ZA')} · {formatZar(fromRandInput(o.pending.value_zar))}</b><small>Pending</small></span>
  </div>
  {o.amount_unknown_rows>0&&<p role="status" className="sm-bad">{o.amount_unknown_rows.toLocaleString('en-ZA')} rows have no readable amount. Values shown are partial totals from readable amounts only; the source total cannot be confirmed.</p>}
  {o.products?<table className="sm-table"><caption>Life and funeral</caption><thead><tr><th>Product</th><th>Claims</th><th>Value</th><th>Paid</th><th>Flagged</th></tr></thead><tbody>{o.products.map(p=><tr key={p.product}><td>{p.product}</td><td>{p.claims}</td><td>{formatZar(fromRandInput(p.value_zar))}</td><td>{p.paid}</td><td>{p.flagged}</td></tr>)}</tbody></table>:<p className="network-muted">No product column in this file, so life and funeral are not split.</p>}
  <table className="sm-table"><caption>By month</caption><thead><tr><th>Month</th><th>Claims</th><th>Value</th><th>Flagged</th></tr></thead><tbody>{o.months.map(m=><tr key={m.month}><td>{m.month}</td><td><span className="sm-bar" style={{width:`${Math.round(m.claims/maxMonth*100)}%`}}/>{m.claims}</td><td>{formatZar(fromRandInput(m.value_zar))}</td><td>{m.flagged}</td></tr>)}</tbody></table>
  <ul className="sm-facts">
   <li><strong>Missing documents:</strong> {o.missing_documentation==null?'document column not in this file':o.missing_documentation}</li>
   <li><strong>Repeated claim references:</strong> {o.duplicate_records.repeated_claim_refs} · <strong>identical export rows retained:</strong> {o.duplicate_records.export_rows_retained ?? 0} · payment-run verification required</li>
  </ul>
  <div className="sm-recon"><h5>Check against the insurer system</h5>
   <div className="network-controls"><label>Rows in source<input aria-label="Rows in source system" inputMode="numeric" value={declRows} onChange={e=>setDeclRows(e.target.value)} placeholder="e.g. 2000"/></label><label>Total in source (R)<input aria-label="Total in source system" inputMode="decimal" value={declTotal} onChange={e=>setDeclTotal(e.target.value)} placeholder="e.g. 61250000"/></label></div>
   <p role="status" className={rec.status==='differs'||rec.status==='incomplete'?'sm-bad':rec.status==='matches'?'sm-ok':'network-muted'}>{rec.note}{rec.rows_difference!=null&&rec.rows_difference!==0?` Rows differ by ${rec.rows_difference}.`:''}{rec.total_difference_zar!=null&&Math.abs(rec.total_difference_zar)>=0.005?` Known total differs by ${formatZar(fromRandInput(rec.total_difference_zar))}.`:''}</p></div>
  {o.import_exceptions.length>0&&<details className="network-info"><summary>Import exceptions ({o.import_exceptions.length})</summary><ul>{o.import_exceptions.map(w=><li key={w}>{w}</li>)}</ul></details>}

  {Boolean(o.payment_status_conflicts)&&<p role="status">{o.payment_status_conflicts} exact claim references have contradictory payment statuses. Source totals retain all rows, but no paid/pending financial position or prevention/recovery eligibility is inferred for these conflicts. Reconcile original transaction history first.</p>}
  <h4 id="sm-flagged">2. Suspicious claims</h4>
  <p className="network-muted"><b>{r.suspicious_summary.claims}</b> flagged · {r.suspicious_summary.high} High · {r.suspicious_summary.medium} Medium · {r.suspicious_summary.low} Low. Each shows the rule that fired, the evidence rows, and an innocent explanation to rule out first.</p>
  <p className="network-muted" data-testid="review-csv-notice">{REVIEW_CSV_NOTICE}</p>
  <div className="network-controls"><label>Risk tier<select aria-label="Filter by risk tier" value={tier} onChange={e=>{setTier(e.target.value);setShowAll(false);}}><option value="all">All tiers</option><option value="High">High (red)</option><option value="amber">Medium and Low (amber)</option><option value="Medium">Medium</option><option value="Low">Low</option></select></label><button type="button" aria-label="Download flagged claims (CSV)" onClick={()=>{const text=flaggedClaimsCsv(r.suspicious);download('flagged-claims.csv',text);setReceipt(`Downloaded flagged-claims.csv: ${r.suspicious.length} flagged claims, ${text.length.toLocaleString('en-ZA')} characters, at ${new Date().toLocaleTimeString('en-ZA')}. Check your Downloads folder.`);}}>Download flagged claims (CSV)</button></div>
  {receipt&&<p role="status" className="sm-ok" data-testid="csv-receipt">{receipt}</p>}
  {findingsCount!=null&&<p className="network-muted" data-testid="findings-note">Why {findingsCount} findings but {r.suspicious_summary.claims} flagged claims: this review counts distinct claims, and adds rules the Findings list further down does not use (shared payout account, shared beneficiary, early claims, cover over other lives, provider share). One claim can carry several findings, and one finding can involve several claims.</p>}
  <ul className="sm-list">{shown.map(s=><li key={s.claim_ref} className="sm-item">
   <button type="button" aria-expanded={open===s.claim_ref} aria-label={`Claim ${s.claim_ref}, ${s.risk_tier} risk`} onClick={()=>setOpen(open===s.claim_ref?'':s.claim_ref)}>
    <span className={tierClass(s.risk_tier)}>{s.risk_tier==='High'?'Red':'Amber'} · {s.risk_tier}</span> <strong>{s.claim_ref}</strong> · {s.product} · {s.amount_zar===null?'Amount unknown':formatZar(fromRandInput(s.amount_zar))} · {s.status} · {s.rules.length} rule{s.rules.length===1?'':'s'} <span className={s.review_status==='Decided'?'sm-ok':'network-muted'}>· {s.review_status}</span>
   </button>
   {open===s.claim_ref&&<div className="sm-detail">
    {s.payment_status_conflict&&<p role="status"><strong>Payment status conflict:</strong> {s.source_status_kinds?.join(', ')}. No status transition is inferred from row order; reconcile source transactions before any action.</p>}
    <p><strong>Why flagged:</strong> {s.rules.join('; ')}.</p>
    <p><strong>Score:</strong> {s.tier_basis}</p>
    <p><strong>Corroboration:</strong> {s.corroboration}. This is a lead, not a probability.</p>
    <p><strong>Rule out first:</strong> {s.limitation}</p>
    <p><strong>Next check:</strong> {s.recommended_next_step}</p>
    <p className="network-muted">Policy {s.policy_ref||'not in file'} · claim date {s.claim_date||'not in file'} · policy age {s.policy_age_days==null?'unknown':`${s.policy_age_days.toLocaleString('en-ZA')} days`}{s.policy_age_band&&s.policy_age_band!=='Unknown'?` · ${s.policy_age_band}`:''} · {s.evidence_rows} evidence row{s.evidence_rows===1?'':'s'} in the file</p>
    <DecisionForm claim={s} disabled={reviewBlocked} onSave={d=>save({...decisions,[s.claim_ref]:d})} onClear={()=>{const n={...decisions};delete n[s.claim_ref];return save(n);}}/>
   </div>}
  </li>)}</ul>
  {list.length>25&&<button type="button" onClick={()=>setShowAll(!showAll)}>{showAll?'Show the first 25':`Show all ${list.length}`}</button>}
  {list.length===0&&<p className="network-muted">No claims in this tier.</p>}

  <h4>3. Investigation outcomes</h4>
  <p className="network-muted">A flag is never counted as fraud. Only a person's recorded decision moves a claim into an outcome. {r.awaiting_decision.claims} claims worth {formatZar(fromRandInput(r.awaiting_decision.value_zar))} are still awaiting a decision.</p>
  <table className="sm-table"><thead><tr><th>Outcome</th><th>Claims</th><th>Value</th></tr></thead><tbody>
   <tr><td>Awaiting human decision</td><td>{r.awaiting_decision.claims}</td><td>{formatZar(fromRandInput(r.awaiting_decision.value_zar))}</td></tr>
   {r.outcomes.map(x=><tr key={x.id}><td>{x.label}</td><td>{x.claims}</td><td>{formatZar(fromRandInput(x.value_zar))}</td></tr>)}</tbody></table>

  <h4>4. Financial position</h4>
  <div className="sm-cards">
   <span><b>{formatZar(fromRandInput(f.paid_on_flagged_zar))}</b><small>Potential exposure: paid on flagged claims (upper bound)</small></span>
   <span><b>{formatZar(fromRandInput(f.pending_flagged_zar))}</b><small>Flagged but not yet paid: could still be held</small></span>
   <span><b>{formatZar(fromRandInput(f.duplicate_payment_surplus_zar))}</b><small>Candidate repeat value · distinct supplied payment references, not bank-confirmed</small></span>
   <span><b>{money(f.payment_prevented_zar)}</b><small>Payment prevented</small></span>
   <span><b>{money(f.recovery_initiated_zar)}</b><small>Recovery initiated</small></span>
   <span><b>{money(f.cash_received_zar)}</b><small>Cash received</small></span>
   <span><b>{money(f.bank_reconciled_zar)}</b><small>Bank reconciled</small></span>
  </div>
  <p className="network-muted">{f.note}</p>
  <p className="network-muted" data-testid="exposure-note">Why the first figure ({formatZar(fromRandInput(f.paid_on_flagged_zar))}) is larger than the value of the flagged claims that were paid ({formatZar(fromRandInput(paidFlaggedValue))}): when a file pays the same claim reference twice, each payment row counts as paid money, while the claim is listed once. The difference of {formatZar(cents(Math.round((f.paid_on_flagged_zar-paidFlaggedValue)*100)))} is the repeat payments.</p>

  <EarlyClaimsBlock early={r.early_claims}/>

  <h4>Money events</h4>
  <p className="network-muted">Record each step with evidence and positive whole-cent amounts. Fractional cents are refused, never rounded. Unsupported total precision holds the computed ledger for reconciliation; original records are retained. A step that would count the same rand twice is refused with the reason.</p>
  <div className="sm-cards" data-testid="ledger-totals">
   <span><b>{money(f.payment_prevented_zar)}</b><small>Payment prevented</small></span>
   <span><b>{money(f.recovery_initiated_zar)}</b><small>Recovery initiated</small></span>
   <span><b>{money(f.cash_received_zar)}</b><small>Cash received</small></span>
   <span><b>{money(f.bank_reconciled_zar)}</b><small>Bank reconciled</small></span>
   <span><b>{ledger.accepted.length?formatZar(fromRandInput(ledger.totals.creditable_zar)):'Not recorded yet'}</b><small>Counted as saved</small></span>
  </div>
  <p className="network-muted">Counted as saved = prevented payments plus bank-reconciled cash. The stages are not added together.</p>
  <p className="network-muted">Cash/bank steps require a separate source-namespaced transaction reference; evidence text is not an identity. These are local recorded steps, not independent bank verification or Finance approval.</p>
  <form className="sm-decide" onSubmit={e=>{e.preventDefault();const amt=Number(evForm.amount.replace(/[R\s,]/g,''));const ev:LedgerEvent={id:'E-'+Date.now().toString(36)+'-'+events.length,claim_ref:evForm.claim.trim(),type:evForm.type,amount_zar:amt,transaction_ref:evForm.transaction.trim()||undefined,evidence:evForm.evidence.trim(),recorded_by:evForm.by.trim(),at:new Date().toISOString()};const t=replayLedger(decided,decisions,[...events,ev]);const bad=t.rejected.find(x=>x.event.id===ev.id);if(bad){setEvMsg(bad.reason);return;}if(!saveEvents([...events,ev])){setEvMsg(storageError?LEDGER_SAVE_FAILURE:REVIEW_WRITE_BLOCKED);return;}setEvMsg('Event recorded.');setEvForm({...evForm,amount:'',transaction:'',evidence:''});}}>
   <label>Claim ref<input aria-label="Claim reference for the event" list="sm-claims" value={evForm.claim} onChange={e=>setEvForm({...evForm,claim:e.target.value})} placeholder="Decided claim"/></label>
   <datalist id="sm-claims">{r.suspicious.filter(x=>x.decision).map(x=><option key={x.claim_ref} value={x.claim_ref}/>)}</datalist>
   <label>Step<select aria-label="Event type" value={evForm.type} onChange={e=>setEvForm({...evForm,type:e.target.value as LedgerEventType})}>{(Object.keys(EVENT_LABELS) as LedgerEventType[]).map(t=><option key={t} value={t}>{EVENT_LABELS[t]}</option>)}</select></label>
   <label>Amount (R)<input aria-label="Event amount" inputMode="decimal" value={evForm.amount} onChange={e=>setEvForm({...evForm,amount:e.target.value})}/></label>
   <label>Transaction reference<input aria-label="Event transaction reference" value={evForm.transaction} onChange={e=>setEvForm({...evForm,transaction:e.target.value})} placeholder="Source namespace:receipt or bank transaction" required={evForm.type==='cash_received'||evForm.type==='bank_reconciled'}/></label>
   <label>Evidence reference<input aria-label="Event evidence" value={evForm.evidence} onChange={e=>setEvForm({...evForm,evidence:e.target.value})} placeholder="Letter, receipt or bank line"/></label>
   <label>Recorded by<input aria-label="Event recorded by" value={evForm.by} onChange={e=>setEvForm({...evForm,by:e.target.value})}/></label>
   <div className="sm-row"><button type="submit" disabled={reviewBlocked} className="network-cta">Record event</button><button type="button" disabled={reviewBlocked} onClick={()=>{const smp=sampleLedgerEvents(decided,decisions);if(!saveEvents([...events.filter(x=>!x.id.startsWith('S-')),...smp.events])){setEvMsg(storageError?LEDGER_SAVE_FAILURE:REVIEW_WRITE_BLOCKED);return;}if(!save({...decisions,...smp.decisions})){setEvMsg(REVIEW_WRITE_BLOCKED);return;}setEvMsg('SAMPLE events loaded on fictional claims, labelled SAMPLE. Your own decisions were not changed.');}}>Load SAMPLE events</button>{events.length>0&&<button type="button" disabled={reviewBlocked} onClick={()=>{if(!saveEvents([])){setEvMsg(storageError?LEDGER_SAVE_FAILURE:REVIEW_WRITE_BLOCKED);return;}setEvMsg('Events cleared.');}}>Clear events</button>}</div>
   {evMsg&&<p role="status" data-testid="event-msg" className={evMsg.startsWith('Event recorded')||evMsg.startsWith('SAMPLE')||evMsg.endsWith('cleared.')?'sm-ok':'sm-bad'} style={{gridColumn:'1/-1',margin:0}}>{evMsg}</p>}
  </form>
  {ledger.rejected.length>0&&<p role="status">{ledger.rejected.length} ledger records are excluded from totals. Review the refusal reasons against original source records; do not round, guess or clear retained evidence to make the totals fit.</p>}
  {ledger.rejected.length>0&&<details className="network-info"><summary>Refused events ({ledger.rejected.length})</summary><ul>{ledger.rejected.map(x=><li key={x.event.id}>{x.event.claim_ref} · {EVENT_LABELS[x.event.type]} · {x.event.id} · {formatZar(fromRandInput(x.event.amount_zar))} · Transaction reference: {x.event.transaction_ref||'Not supplied'}: {x.reason}</li>)}</ul></details>}
  {ledger.accepted.length>0&&<table className="sm-table" data-testid="event-table"><thead><tr><th>Claim</th><th>Step</th><th>Amount</th><th>Transaction reference</th><th>Evidence</th><th>By</th></tr></thead><tbody>{ledger.accepted.map(x=><tr key={x.id}><td>{x.claim_ref}</td><td>{EVENT_LABELS[x.type]}</td><td>{formatZar(fromRandInput(x.amount_zar))}</td><td>{x.transaction_ref||'Not supplied'}</td><td>{x.evidence}</td><td>{x.recorded_by}</td></tr>)}</tbody></table>}

  <MonitoringBlock m={r.monitoring}/>
  <h4>5. What to do next</h4>
  <ol className="sm-recs">{r.recommendations.map(x=><li key={x.title}><strong>{x.title}.</strong> {x.detail}<small>Based on: {x.basis}</small></li>)}</ol>
  <details className="network-box"><summary>Limits</summary><ul>{r.limits.map(x=><li key={x}>{x}</li>)}</ul></details>
 </section>;
}
