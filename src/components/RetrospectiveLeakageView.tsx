import React from 'react';
import { HistoricalAuditUpload } from './HistoricalAuditUpload';
import { InfoNote } from './Note';
import {formatZar} from '../utils/format';
import {analyseLeakage,analyseRows,demoCsv,parseCsv} from '../lib/engine/leakageEngine';
import {ingestCsvText, type IngestReport} from '../lib/engine/claimsFileIngest';
import type {Finding} from '../../server/retrospectiveLeakage';
import type {RecoveryCaseInput, RoleId} from '../lib/engine/types';
import type {NavRoute} from './LayoutShell';
import {SixMonthReviewPanel} from './SixMonthReviewPanel';
import {LookbackNetworkSection} from './network/LookbackNetworkSection';
import type {CollisionResult} from '../lib/engine/collisionRules';
import type {SixMonthReview} from '../lib/engine/sixMonthReview';
import {plainText} from '../lib/plainLabels';
import {safeExternalHref} from '../lib/tools/safeLink';
import {authHeader} from '../lib/auth/clientAuth';
import {newPseudonymKey,pseudonymiseRows,rowsToCsv,TEST_RUN_NOTICE,type PseudonymReport} from '../lib/engine/pseudonymise';
import {decodeCsvBytes,describeReadFailure,lookbackUploadParts,readChosenFileBytes,readChosenInput} from '../lib/intake/readUpload';
import { csvRow } from '../lib/csvCell';

type Row=Record<string,string>;
type Candidate={subject:string;claims:string[];paid_zar:number;amount_unknown_rows?:number;rules:string[];suggested_next_step:string};
type Checklist={step:string;detail:string;source:string;url:string;cost:string};
type Source={name:string;what:string;cost:string;url:string;use:string};
type Analysis={checks_not_used?:{rule:string;reason:string}[];file_name:string;synthetic:boolean;format?:string;sheet_name?:string;ingest_report?:IngestReport;summary:{claims_analysed:number;paid_claims:number;conflicting_payment_status_claims?:number;unknown_status_claims?:number;unknown_status_value_zar?:number;unknown_amount_rows?:number;total_paid_zar:number;flagged_claims:number;flagged_paid_zar:number;findings_count:number;by_rule:Record<string,number>};review?:SixMonthReview;network?:CollisionResult;findings:Finding[];recovery_candidates:Candidate[];death_checklist:Checklist[];tracing_sources:Source[];limits:string[]};

const TEMPLATE='claim_ref,policy_ref,insured_id,insured_name,policyholder_id,claimant_name,beneficiary_name,bank_account,phone,document_hash,funeral_parlour,doctor,agent,amount_zar,claim_date,policy_inception_date,status,household\nEX-001,POL-001,ID-001,Example Person,HDR-001,Example Claimant,Example Beneficiary,ACC-001,PH-001,DOC-001,Example Parlour,Example Doctor,Example Agent,150000,2026-10-01,2024-01-15,paid,HH-001\n';

function download(name:string,text:string){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));a.download=name;a.click();URL.revokeObjectURL(a.href);}
// Uploaded cells go through csvCell (F-23): a cell such as =HYPERLINK(...) is exported as text, never as a formula.
export function evidenceCsv(f:Pick<Finding,'id'|'rule'|'status'|'evidence_rows'>){const cols=[...new Set(f.evidence_rows.flatMap(r=>Object.keys(r)))];return [csvRow(['finding_id','rule','status',...cols]),...f.evidence_rows.map(r=>csvRow([f.id,f.rule,f.status,...cols.map(c=>r[c]??'')]))].join('\n')+'\n';}
const costClass=(c:string)=>c==='Free'?'network-cost network-cost-free':'network-cost network-cost-fee';

const RECOVERY_PREFILL_KEY='nahashield-recovery-prefill';

function monthLabel(iso:string){return new Date(iso+'T00:00:00').toLocaleDateString('en-ZA',{month:'short',year:'numeric'});}

export function FileCheckCard({report,sheetName}:{report:IngestReport;sheetName?:string}){
 return <section className="network-box"><h3>File check</h3><p className="network-muted">What was understood from the uploaded file{sheetName?` (sheet: ${sheetName})`:''}.</p>
 <div className="network-stats">
  <span><b>{report.rows_used}</b> claims{report.rows_read!==report.rows_used?` (${report.rows_read} read)`:''}</span>
  <span><b>{report.months_covered?`${report.months_covered} months`:'No dates'}</b>{report.first_claim_date&&report.last_claim_date&&<><br/><small>{monthLabel(report.first_claim_date)} to {monthLabel(report.last_claim_date)}</small></>}</span>
 </div>
 <details className="network-info"><summary>What was understood</summary>
 {report.columns_mapped.length>0&&<p className="network-muted"><strong>Columns understood:</strong> {report.columns_mapped.map(m=>`${m.from} → ${m.to}`).join(' · ')}</p>}
 {report.columns_ignored.length>0&&<p className="network-muted"><strong>Columns not used:</strong> {report.columns_ignored.join(', ')}</p>}
 </details>
 {report.warnings.length>0?<ul className="network-links">{report.warnings.map(w=><li key={w}>{w}</li>)}</ul>:<p className="network-muted">No gaps or duplicates found.</p>}
 </section>;
}

// Reads a chosen file as text. Some browsers and automation tools hand over a file whose text() never settles,
// so try FileReader as well and give up after 15 seconds with a clear error instead of spinning forever.
export function RetrospectiveLeakageView({onNavigate,activeRole}:{onNavigate?:(route:NavRoute)=>void;activeRole?:RoleId}){
 const[data,setData]=React.useState<Analysis|null>(null),[error,setError]=React.useState(''),[busy,setBusy]=React.useState(false),[ruleFilter,setRuleFilter]=React.useState('all'),[sentCase,setSentCase]=React.useState('');
 const sample=()=>{setBusy(true);setError('');fetch('/api/leakage/demo').then(r=>{if(!r.ok)throw Error('api unavailable');return r.json()}).then(setData).catch(()=>{try{setData({file_name:'sample-6-month-claims.csv',synthetic:true,...analyseLeakage(demoCsv())})}catch(e){setError((e as Error).message)}}).finally(()=>setBusy(false));};
 const funeral=()=>{setBusy(true);setError('');setSentCase('');fetch('/api/leakage/funeral-sample',{headers:authHeader()}).then(async r=>{const b=await r.json().catch(()=>({}));if(!r.ok)throw Error((b as {error?:string}).error||'api unavailable');return b as Analysis;}).then(setData).catch(()=>setError('Could not load the funeral sample. Refresh the page and try again.')).finally(()=>setBusy(false));};
 const networkSample=()=>{setBusy(true);setError('');setSentCase('');fetch('/api/leakage/network-sample',{headers:authHeader()}).then(async r=>{const b=await r.json().catch(()=>({}));if(!r.ok)throw Error((b as {error?:string}).error||'api unavailable');return b as Analysis;}).then(setData).catch(()=>setError('Could not load the claim network sample. Refresh the page and try again.')).finally(()=>setBusy(false));};
 const sixMonth=()=>{setBusy(true);setError('');setSentCase('');fetch('/api/leakage/six-month-demo',{headers:authHeader()}).then(async r=>{const b=await r.json().catch(()=>({}));if(!r.ok)throw Error((b as {error?:string}).error||'api unavailable');return b as Analysis;}).then(setData).catch(err=>setError('Could not load the six-month sample: '+(err as Error).message)).finally(()=>setBusy(false));};
 const lastKey=React.useRef('');const lastAt=React.useRef(0);
 const[testRun,setTestRun]=React.useState(false),[pseudo,setPseudo]=React.useState<PseudonymReport|null>(null);
 const onFileOnce=(e:React.FormEvent<HTMLInputElement>)=>{const f=e.currentTarget.files?.[0];if(!f)return;onFile(e as unknown as React.ChangeEvent<HTMLInputElement>);};
 const onFile=(e:React.ChangeEvent<HTMLInputElement>)=>{
  const f=e.target.files?.[0];if(!f)return;
  const input=e.currentTarget;
  const key=f.name;
  // The browser can fire both input and change for one choice: read the file once only.
  if(lastKey.current===key&&Date.now()-lastAt.current<5000)return;
  lastKey.current=key;lastAt.current=Date.now();
  // First statement that touches the file: start reading its bytes now, before any state change or re-render (same as Intake).
  const bytesP=readChosenInput(input,f);bytesP.catch(()=>{});
  setBusy(true);setError('');setSentCase('');
  const isExcel=/\.(xlsx|xlsm)$/i.test(f.name);
  setPseudo(null);
  if(testRun&&isExcel){setBusy(false);lastAt.current=0;setError('Test runs pseudonymise CSV files in this browser. Save the sheet as CSV and choose it again, or use scripts/pseudonymise-claims.mts on your own machine.');return;}
  if(testRun){
   // Test run: pseudonyms are made here, in this browser. Only the pseudonymised rows are sent; the key is dropped after this call.
   bytesP.then(bytes=>{
    const {rows}=ingestCsvText(decodeCsvBytes(bytes),f.name,parseCsv);
    const {rows:masked,report}=pseudonymiseRows(rows,newPseudonymKey());
    return fetch('/api/leakage/analyse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({csv:rowsToCsv(masked),file_name:'pseudonymised-'+f.name})})
     .then(async r=>{const body=await r.json().catch(()=>({}));if(!r.ok)throw Error((body as {error?:string}).error||'api unavailable');setPseudo(report);setData(body as Analysis);});
   }).catch(()=>{lastAt.current=0;setError('This file could not be pseudonymised and checked. Check that it is a CSV export with a header row, then choose it again.');}).finally(()=>setBusy(false));
   return;
  }
  bytesP.then(bytes=>{
   const parts=lookbackUploadParts(f.name,bytes);
   const ac=new AbortController();const to=setTimeout(()=>ac.abort(),180000);
   return fetch('/api/leakage/upload',{signal:ac.signal,method:'POST',headers:parts.headers,body:parts.body as BodyInit})
    .then(async r=>{const body=await r.json().catch(()=>({}));if(!r.ok)throw Error((body as {error?:string}).error||'api unavailable');return body as Analysis;})
    .then(setData)
    .catch(err=>setError((isExcel?'Could not analyse this workbook: ':'Server analysis failed. No browser fallback or successful result is claimed: ')+(err as Error).message))
    .finally(()=>{clearTimeout(to);setBusy(false);});
  },err=>{lastAt.current=0;setError('Could not read this file ('+describeReadFailure(err)+'). Choose it again, or use the sample file.');setBusy(false);});
 };
 React.useEffect(()=>{if(window.location.hash==='#sample'||window.location.hash==='#demo')sample();},[]);
 // Handoff from the Intake screen: an analysis produced there opens here.
 const[intakeSource,setIntakeSource]=React.useState('');
 React.useEffect(()=>{
  try{
   const raw=localStorage.getItem('nahashield-intake-analysis');
   if(!raw)return;
   localStorage.removeItem('nahashield-intake-analysis');
   const payload=JSON.parse(raw) as Analysis;
   setIntakeSource(payload.file_name||'intake');
   setData(payload);
  }catch{/* ignore an unreadable handoff */}
 },[]);
 const groups=React.useMemo(()=>{const m=new Map<string,Finding[]>();for(const f of data?.findings??[])if(ruleFilter==='all'||f.rule===ruleFilter){if(!m.has(f.rule))m.set(f.rule,[]);m.get(f.rule)!.push(f);}return m;},[data,ruleFilter]);
 const totalToChase=React.useMemo(()=>(data?.recovery_candidates??[]).reduce((t,c)=>t+((c.amount_unknown_rows??0)>0?0:c.paid_zar),0),[data]);
 const sendToRecovery=(c:Candidate,i:number)=>{
  if((c.amount_unknown_rows??0)>0)return;
  const prefill:Partial<RecoveryCaseInput>&{leakage_note:string}={
   case_id:`LEAK-${Date.now().toString(36).toUpperCase()}-${i+1}`,
   policy_ref:'LEAKAGE-FILE',
   claim_ref:c.claims.join('; '),
   defendant_alias:c.subject,
   original_payout:Math.round(c.paid_zar),
   fraud_basis:`Leakage review leads (${c.rules.join('; ')}). Leads, not findings: a human investigator confirms before any recovery step.`,
   title_type:'None',
   primary_residence:false,
   est_sale_proceeds:0,
   senior_bonds:0,
   municipal_arrears:0,
   legal_costs:0,
   ring_flag:false,
   leakage_note:'Prefilled from a Leakage review of an uploaded claims file. The file says nothing about assets, title or employment: the recoveries lead completes those before registering the case.',
  };
  try{localStorage.setItem(RECOVERY_PREFILL_KEY,JSON.stringify(prefill));}catch{/* storage unavailable */}
  setSentCase(c.subject);
  onNavigate?.('/recovery');
 };
 
 const uploadPanel = (
  <>

 <section className="network-box"><div className="network-controls"><label>Upload claims file (CSV or Excel)<input aria-label="Upload claims file" type="file" accept=".csv,.xlsx,.xlsm,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} onInput={onFileOnce}/></label><label className="lb-testrun"><input type="checkbox" checked={testRun} onChange={e=>setTestRun(e.target.checked)} data-testid="test-run-pseudonyms"/> Test run: replace names, ID numbers and contact details with pseudonyms in this browser first (CSV)</label><div className="network-option" role="group" aria-labelledby="lb-sample-h"><span id="lb-sample-h">Or try the sample</span><button type="button" className="network-cta" onClick={sample} disabled={busy} aria-describedby="lb-sample-d">{busy?'Analysing...':'Load sample file'}</button><small id="lb-sample-d">38 fictional claims · 6 months</small></div><div className="network-option" role="group" aria-labelledby="lb-six-h"><span id="lb-six-h">Six-month review</span><button type="button" className="network-cta" onClick={sixMonth} disabled={busy} aria-describedby="lb-six-d">{busy?'Analysing...':'Load synthetic six-month book'}</button><small id="lb-six-d">About 2,000 fictional claims · May to Oct 2026 · labelled SYNTHETIC</small></div><div className="network-option" role="group" aria-labelledby="lb-fun-h"><span id="lb-fun-h">Funeral book with leakage</span><button type="button" className="network-cta" data-testid="load-funeral-sample" onClick={funeral} disabled={busy} aria-describedby="lb-fun-d">{busy?'Analysing...':'Load funeral sample'}</button><small id="lb-fun-d">420 fictional funeral claims · overpaid, paid twice, ID and contact checks</small></div><div className="network-option" role="group" aria-labelledby="lb-net-h"><span id="lb-net-h">Where claims meet</span><button type="button" className="network-cta" data-testid="load-network-sample" onClick={networkSample} disabled={busy} aria-describedby="lb-net-d">{busy?'Analysing...':'Load claim network sample'}</button><small id="lb-net-d">About 900 fictional claims · one planted pattern and one innocent look-alike per rule</small></div></div><details className="network-info"><summary>Columns and template</summary><p className="network-muted">Your own column names are fine: "Claim No", "Amount Paid", "Date of Loss" and similar are recognised automatically, and the file check shows what each column was read as. Only a claim reference column is required. Optional columns add checks: insured_gender and insured_birth_date (checked against the ID number), claimant_id, email, address, account_holder, sum_assured_zar, benefit_due_zar, premium_arrears_zar, last_premium_date, reinstatement_date, parlour_invoice_zar, parlour_paid_zar, excess_zar, excess_recovered_zar, salvage_value_zar, salvage_recovered_zar, third_party_liable, third_party_recovered_zar, province, dha_office, death_registered_date, received_at, payment_date, cause_of_death, saps_case_number, saps_station, language, claimant_relationship (the claimant's link to the deceased) and informant (who reported the death). The fullest template: {`claim_ref, policy_ref, insured_id, insured_name, policyholder_id, claimant_name, beneficiary_name, bank_account, phone, document_hash, funeral_parlour, doctor, agent, amount_zar, claim_date, policy_inception_date, status, household`}. Dates can be YYYY-MM-DD, DD/MM/YYYY or Excel dates; amounts in rand. Only explicit paid or settled source statuses contribute to paid values. Missing or unrecognised statuses stay unknown, not pending. Source labels are not bank verification.</p><button type="button" onClick={()=>download('claimtrace-claims-template.csv',TEMPLATE)}>Download template CSV</button></details>{error&&<p role="alert">{error}</p>}</section>
   <HistoricalAuditUpload onResult={setData}/>
  </>
 );
return <div className="network-page"><div className="network-safety"><button type="button" className="network-more" onClick={() => onNavigate?.('/workbench')}>Explore this cohort in the Intelligence Workbench</button> — ask portfolio questions across your claims files with Lumen.</div><div className="network-safety ct-inline-note">Leads, not findings · nothing is paid, stopped or recovered automatically<InfoNote title="How the scan works"><p>Upload a claims export as it comes: CSV or Excel, your own column names, gaps and duplicates included. The file check below shows exactly what was understood before any finding is trusted.</p><p>It marks the claims a human investigator should open first, with the evidence rows attached. Quick-preview files are transient. Resumable audits retain the original source and result on the server. No claim, payment or recovery action is taken.</p><p>Built for the retrospective assignment: <strong>find leakage in past claims, prove it, then recover.</strong> Duplicates, shared accounts, reused documents, repeat beneficiaries, early claims and originator concentration are flagged with their amounts. Post-payment findings become ranked recovery candidates with a rand value and a next step. Every amount comes from the supplied file only.</p><div data-testid="dup-rules"><h4>Duplicate checks</h4><table><thead><tr><th>Rule</th><th>What it compares</th><th>Possible innocent explanation</th></tr></thead><tbody><tr><td>Cover over another life</td><td>Policies where the same person is covered under more than one policyholder</td><td>Family and employer schemes often cover the same person.</td></tr><tr><td>Beneficiary across unrelated lives</td><td>One beneficiary named on policies for lives with no shared household or surname</td><td>A funeral parlour or a guardian can be named legitimately.</td></tr><tr><td>Same insured, date and amount</td><td>Claims with identical insured, event date and amount</td><td>A resubmission after a rejected form.</td></tr><tr><td>Same insured paid more than once</td><td>Two payments against one claim reference</td><td>A bank reversal and re-pay.</td></tr><tr><td>Cross-insurer matching</td><td>Locked: needs written authorisation and a data-sharing agreement</td><td>Not run. Nothing is shared.</td></tr></tbody></table><p className="network-muted">Each hit is a lead for a person to check against the source record. Counts are counts of rule hits, not findings.</p></div></InfoNote></div>
 {!data && uploadPanel}
 {intakeSource&&<p className="network-safety">From Intake: {intakeSource} · analysed in memory, nothing stored</p>}
 {data&&<>
 {pseudo&&<p role="status" className="lb-pseudo" data-testid="pseudonym-report"><strong>{TEST_RUN_NOTICE}</strong> Replaced in this browser: {Object.entries(pseudo.replaced).map(([c,n])=>`${c.replace(/_/g," ")} (${n})`).join(', ')}. Key {pseudo.key_fingerprint} was not stored. Claim references are kept so you can find each lead in your own system.</p>}
 <div className="network-stats"><span><b>{data.summary.claims_analysed}</b> claims</span><span><b>{formatZar(data.summary.total_paid_zar)}</b> readable paid value</span><span><b>{data.summary.findings_count}</b> findings</span><span><b>{formatZar(data.summary.flagged_paid_zar)}</b> readable flagged value</span></div>
 {Boolean(data.summary.unknown_amount_rows)&&<p role="status" className="ct-inline-note">{data.summary.unknown_amount_rows} rows have no readable amount. Paid and flagged values include readable amounts only; candidates with missing amounts cannot be sent to the Recovery Desk until the source is checked.</p>}
 {data.review&&<SixMonthReviewPanel review={data.review} fileName={data.file_name} findingsCount={data.summary.findings_count}/>}
 {data.network&&<LookbackNetworkSection network={data.network} synthetic={data.synthetic}/>}
 {data.ingest_report&&<FileCheckCard report={data.ingest_report} sheetName={data.sheet_name}/>}
 {Boolean(data.summary.conflicting_payment_status_claims)&&<p role="status">{data.summary.conflicting_payment_status_claims} exact claim references have contradictory payment statuses. Source totals retain all rows; conflicts are excluded from inferred financial positions and recovery candidates pending reconciliation.</p>}
 {(data.checks_not_used??[]).map(c=><p key={c.rule} role="status" className="ct-inline-note"><b>Not used: {c.rule}.</b> {c.reason}</p>)}
 {Boolean(data.summary.unknown_status_claims)&&<p role="status">{data.summary.unknown_status_claims} rows have unknown payment status ({formatZar(data.summary.unknown_status_value_zar??0)} source value). Excluded from paid and pending money positions; verify source and payment records.</p>}
 <section className="network-box"><h3>Findings</h3><label>Rule<select aria-label="Filter findings by rule" value={ruleFilter} onChange={e=>setRuleFilter(e.target.value)}><option value="all">All rules</option>{Object.keys(data.summary.by_rule).map(r=><option key={r}>{r} ({data.summary.by_rule[r]})</option>)}</select></label><p className="network-muted">{data.findings.length} findings · {data.summary.flagged_claims} paid claims · {data.file_name}{data.synthetic?' (sample)':''}</p><div className="network-flags">{[...groups.entries()].map(([rule,fs])=>fs.map(f=><article key={f.id}><span className="network-badge">Review</span><h4>{rule}</h4><p><strong>{f.subject}</strong> · {f.claim_refs.length} claim(s) · <mark>{f.amount_unknown_rows>0?(f.amount_flagged_zar>0?`Known amounts ${formatZar(f.amount_flagged_zar)} · ${f.amount_unknown_rows} unknown`:`Amount unknown · ${f.amount_unknown_rows} row(s)`):formatZar(f.amount_flagged_zar)}</mark></p><details><summary>Evidence & next check</summary><p>{f.reason}</p><p><strong>Claims:</strong> {f.claim_refs.join(', ')}</p><p><strong>Possible innocent explanation:</strong> {f.innocent_explanation}</p><p><strong>Next check:</strong> {f.next_check}</p><div className="network-table-wrap"><table className="network-table"><thead><tr>{Object.keys(f.evidence_rows[0]).slice(0,7).map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{f.evidence_rows.slice(0,12).map((r,i)=><tr key={i}>{Object.keys(f.evidence_rows[0]).slice(0,7).map(c=><td key={c}>{r[c]}</td>)}</tr>)}</tbody></table></div>{f.evidence_rows.length>12&&<p className="network-muted">Showing 12 of {f.evidence_rows.length} evidence rows; the pack below has all.</p>}<p><button type="button" onClick={()=>download(f.id+'-evidence-pack.csv',evidenceCsv(f))}>Download evidence pack (CSV)</button>{f.death_checklist&&<> Run the <a href="#death-checklist">death check</a>.</>}{f.tracing&&<> Trace with the <a href="#tracing-sources">free sources</a>.</>}</p></details></article>))}</div>{data.findings.length===0&&<p>No findings in this file.</p>}</section>
 <section className="network-box"><h3>Money to recover</h3><p className="network-muted">{data.recovery_candidates.length?<>Known value across complete candidates: <mark>{formatZar(totalToChase)}</mark> · {data.recovery_candidates.filter(c=>(c.amount_unknown_rows??0)>0).length} candidate(s) with missing amounts are excluded until checked.</>:<>No paid claims inside findings, so nothing to recover from this file.</>}</p>
 {data.recovery_candidates.length>0&&<div className="network-flags">{data.recovery_candidates.map((c,i)=><article key={c.subject}><span className="network-badge">Recover</span><h4>{(c.amount_unknown_rows??0)>0?(c.paid_zar>0?`Known amount ${formatZar(c.paid_zar)} · ${c.amount_unknown_rows} row(s) unknown`:`Amount unknown · ${c.amount_unknown_rows} row(s)`):`Recover up to ${formatZar(c.paid_zar)}`}</h4><p><strong>{c.subject}</strong> · {c.claims.length} claim(s): {c.claims.join(', ')}</p><p><strong>Why:</strong> {c.rules.join('; ')}.</p><details><summary>Recovery plan, step by step</summary><ol className="network-links"><li>Trace free first with the <a href="#tracing-sources">tracing sources</a> below: confirm who received the money and where they are.</li><li>Confirm the finding with the evidence pack: match the claim rows to the payment runs before anyone is accused of anything.</li><li>Send the case to the Recovery Desk. The recoveries lead adds asset and employment details, and the desk works out the net recoverable value and the cheapest route.</li><li>A human makes every decision. Nothing here contacts anyone, stops a payment or starts legal action on its own.</li></ol><p><button type="button" className="network-cta" disabled={(c.amount_unknown_rows??0)>0} onClick={()=>sendToRecovery(c,i)}>Send to Recovery Desk</button> {(c.amount_unknown_rows??0)>0?<small>Check the missing source amount before creating a recovery prefill.</small>:<small>Opens the Recovery Desk with this case prefilled. Registering a case needs the Forensics lead or Legal / Recoveries view.</small>}</p></details></article>)}</div>}
 {sentCase&&<p className="network-muted">Prefilled for the Recovery Desk: {sentCase}. Complete the asset fields there and register.</p>}
 </section>
 <section className="network-box" id="death-checklist"><h3>Verify a death</h3><p className="network-safety">Free checks first · Home Affairs decides</p><ol className="network-links">{data.death_checklist.map(s=><li key={s.step}><details><summary>{s.step}<span className={costClass(s.cost)}>{s.cost}</span></summary><p>{plainText(s.detail)}</p><small>{s.source}{safeExternalHref(s.url)?<> · <a href={safeExternalHref(s.url)} target="_blank" rel="noreferrer">open source</a></>:null}</small></details></li>)}</ol></section>
 <section className="network-box" id="tracing-sources"><h3>Tracing sources</h3><p className="network-safety"><mark>Free first</mark> · fee sources marked</p><ol className="network-links">{data.tracing_sources.map(s=><li key={s.name}><details><summary>{s.name}<span className={costClass(s.cost)}>{s.cost}</span></summary><p>{safeExternalHref(s.url)?<a href={safeExternalHref(s.url)} target="_blank" rel="noreferrer">{s.url.replace('https://','')}</a>:<span>{s.url}</span>}</p><p>{s.what}</p><p className="network-muted">{s.use}</p></details></li>)}</ol></section>
 <details className="network-box"><summary>Limits</summary><ul>{data.limits.map(x=><li key={x}>{x}</li>)}</ul></details>
 </>}
 {data&&<details className="lb-run-another" open><summary>Run another look-back or upload a different file</summary><div className="lb-run-another-body">{uploadPanel}</div></details>}

 {!data&&!busy&&!error&&<p className="network-muted">Load the sample or upload a claims file to see findings.</p>}
 {busy&&<p role="status">Analysing claims file...</p>}
 </div>;
}
