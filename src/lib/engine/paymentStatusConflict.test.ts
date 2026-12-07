import test from 'node:test';
import assert from 'node:assert/strict';
import {analyseRows,type ClaimRow} from './leakageEngine';
import {buildSixMonthReview} from './sixMonthReview';
import {classify} from './retroAudit';
import {replayLedger,type LedgerEvent} from './claimLedger';
const row=(status:string,index=0):ClaimRow=>({claim_ref:'SYN-CONFLICT',insured_id:'SYN-LIFE',claimant_name:'SYN-CLAIMANT',amount_zar:'25000',claim_date:'2026-06-10',policy_inception_date:'2026-06-01',product:'Funeral',status,payment_ref:`SYN-PAY-${index}`,payment_date:'2026-06-10'});
for(const pair of [['paid','pending'],['paid','rejected'],['paid','unknown'],['pending','rejected'],['pending','approved']])test(`same claim ${pair.join('/')} is held unknown in either row order, without recovery/prevention positions`,()=>{
  for(const statuses of [pair,[...pair].reverse()]){
    const rows=statuses.map(row);const before=structuredClone(rows);const analysis=analyseRows(rows);const review=buildSixMonthReview(rows);const claim=review.suspicious.find(s=>s.claim_ref==='SYN-CONFLICT')!;
    assert(claim);assert.equal(claim.status,'unknown');assert.equal(claim.payment_status_conflict,true);assert.equal(classify(claim).cls,'C');
    assert.equal(analysis.summary.conflicting_payment_status_claims,1);assert.equal(review.overview.payment_status_conflicts,1);
    assert.equal(analysis.summary.total_paid_zar,statuses.includes('paid')?25000:0,'source-paid rows remain visible, not asserted as settled money');
    assert.equal(analysis.summary.flagged_paid_zar,0);assert.equal(analysis.summary.flagged_claims,0);assert.deepEqual(analysis.recovery_candidates,[]);
    assert(analysis.findings.some(f=>f.rule==='Possible duplicate payment'));assert(analysis.findings.every(f=>f.amount_flagged_zar===0));
    assert.equal(review.financial.paid_on_flagged_zar,0);assert.equal(review.financial.pending_flagged_zar,0);assert.equal(review.financial.duplicate_payment_surplus_zar,0);assert.equal(review.overview.ppr?.open_funeral,0);
    assert.match(claim.recommended_next_step,/reconcil/i);assert(review.overview.import_exceptions.some(w=>/conflict|contradict/i.test(w)));
    const decisions={[claim.claim_ref]:{outcome:'possible_fraud_open' as const,action:'escalate' as const,rationale:'SYN source reconciliation required',decided_at:'2026-06-11T00:00:00Z'}};
    const events:LedgerEvent[]=['prevented','recovery_initiated'].map((type,i)=>({id:`SYN-E-${i}`,claim_ref:claim.claim_ref,type:type as LedgerEvent['type'],amount_zar:1,evidence:'SYN-PROOF',recorded_by:'SYN-REVIEWER',at:'2026-06-11T00:00:00Z'}));
    const ledger=replayLedger(review,decisions,events);assert.equal(ledger.accepted.length,0);assert.equal(ledger.rejected.length,2);assert.deepEqual(rows,before);
  }
});
test('paid/settled aliases agree rather than fabricating a conflict',()=>{
  const rows=[row('Paid',0),row(' SETTLED ',1)];const analysis=analyseRows(rows);const review=buildSixMonthReview(rows);
  assert.equal(review.suspicious[0].payment_status_conflict,false);assert.equal(review.suspicious[0].status,'paid');assert.equal(analysis.summary.conflicting_payment_status_claims,0);assert.equal(analysis.summary.total_paid_zar,50000);assert.equal(analysis.summary.flagged_paid_zar,50000);assert.equal(review.financial.duplicate_payment_surplus_zar,25000);assert(analysis.recovery_candidates.length>0);
});
test('pending/open aliases retain existing pending behaviour',()=>{
  const rows=[row('pending'),row('open',1)];const review=buildSixMonthReview(rows);assert.equal(review.suspicious[0].payment_status_conflict,false);assert.equal(review.suspicious[0].status,'pending');assert.equal(review.financial.pending_flagged_zar,50000);
});
test('conflict resolution is row-order independent and does not invent source chronology',()=>{
  const rows=[row('paid'),row('pending',1),row('rejected',2)];
  const project=(input:ClaimRow[])=>{const s=buildSixMonthReview(input).suspicious[0];return{status:s.status,conflict:s.payment_status_conflict,kinds:s.source_status_kinds};};
  assert.deepEqual(project(rows),{status:'unknown',conflict:true,kinds:['paid','pending','rejected']});assert.deepEqual(project([...rows].reverse()),project(rows));
});
test('conflicts are exact-reference scoped: another claim cannot suppress a healthy paid candidate',()=>{
  const rows=[row('paid'),row('pending',1),{...row('paid',2),claim_ref:'SYN-HEALTHY',insured_id:'SYN-LIFE-OTHER'}];const analysis=analyseRows(rows);const review=buildSixMonthReview(rows);
  assert.equal(analysis.summary.conflicting_payment_status_claims,1);assert.equal(analysis.summary.total_paid_zar,50000);assert.equal(analysis.summary.flagged_paid_zar,25000);assert(analysis.recovery_candidates.every(c=>!c.claims.includes('SYN-CONFLICT')));assert(analysis.recovery_candidates.some(c=>c.claims.includes('SYN-HEALTHY')));assert.equal(review.suspicious.find(s=>s.claim_ref==='SYN-HEALTHY')?.status,'paid');
});

test('review panel and CSV explicitly disclose conflict and normalized source kinds; legacy exports do not fabricate conflict clearance',async()=>{
  const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');const {SixMonthReviewPanel,flaggedClaimsCsv}=await import('../../components/SixMonthReviewPanel');const {parseCsv}=await import('./leakageEngine');
  const review=buildSixMonthReview([row('paid'),row('pending',1)]);const html=renderToStaticMarkup(createElement(SixMonthReviewPanel,{review,fileName:'SYN-conflict.csv'}));assert.match(html,/contradictory payment statuses/);assert.match(html,/Reconcile original transaction history first/);
  const cells=parseCsv(flaggedClaimsCsv(review.suspicious));const headers=cells[0];assert.equal(cells[1][headers.indexOf('status')],'unknown');assert.equal(cells[1][headers.indexOf('payment_status_conflict')],'true');assert.equal(cells[1][headers.indexOf('source_status_kinds')],'paid; pending');
  const legacy=structuredClone(review.suspicious);delete legacy[0].payment_status_conflict;delete legacy[0].source_status_kinds;const old=parseCsv(flaggedClaimsCsv(legacy));assert.equal(old[1][headers.indexOf('payment_status_conflict')],'Not recorded');assert.equal(old[1][headers.indexOf('source_status_kinds')],'Not recorded');
});
test('exact-reference conflict grouping does not silently merge case, spacing or alias identities',()=>{
  const rows=[row('paid'),{...row('pending',1),claim_ref:'syn-conflict'}];const review=buildSixMonthReview(rows);
  assert.equal(review.overview.payment_status_conflicts,0);assert.equal(review.suspicious.find(s=>s.claim_ref==='SYN-CONFLICT')?.status,'paid');assert.equal(review.suspicious.find(s=>s.claim_ref==='syn-conflict')?.status,'pending');
});
test('non-paid pattern population cannot label contradictory paid rows as repeat settled identities',()=>{
  const rows=[row('paid'),row('pending',1),{...row('paid',2),claim_ref:'SYN-OTHER'}];const result=analyseRows(rows);
  assert(!result.findings.some(f=>f.rule==='Same insured identity paid more than once'));
  assert(result.findings.some(f=>f.rule==='Possible duplicate payment'));
});
