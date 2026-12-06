import test from 'node:test';
import assert from 'node:assert/strict';
import {analyseRows, claimStatusKind, parseCsv, type ClaimRow} from './leakageEngine';
import {ingestCsvText} from './claimsFileIngest';
import {buildSixMonthReview} from './sixMonthReview';
import {classify} from './retroAudit';
import {replayLedger, type LedgerEvent} from './claimLedger';

for (const status of ['', ' ', 'unknown', 'approved', 'authorised', 'authorized', 'processing', 'closed', 'cancelled', 'reversed', 'unpaid', 'not paid', 'paid pending', 'paid_in_full', 'unrecognised-source-value']) {
  test(`source status ${JSON.stringify(status)} stays unknown, not paid or pending`, () => {
    assert.equal(claimStatusKind(status), 'unknown');
  });
}
for (const [status, expected] of [['Paid','paid'],[' SETTLED ','paid'],['Pending','pending'],['In progress','pending'],['under-review','pending'],['awaiting documents','pending'],['referred','pending'],['Declined','rejected'],['REJECTED','rejected'],['Repudiated','rejected']]) {
  test(`known status ${status} retains ${expected} classification`, () => assert.equal(claimStatusKind(status), expected));
}
const row = (ref:string, status:string, amount:string):ClaimRow => ({claim_ref:ref,status,amount_zar:amount,insured_id:'SYN-LIFE',claimant_name:'SYN-CLAIMANT',claim_date:'2026-06-10',policy_inception_date:'2026-06-01',product:'Funeral'});
const book = () => [row('SYN-U','unknown','9000'),row('SYN-A','approved','7000'),row('SYN-B','','11000'),row('SYN-P','pending','12000'),row('SYN-R','rejected','5000'),row('SYN-S','settled','18000'),row('SYN-D','paid','25000')];

test('mixed source statuses exclude uncertain amounts from paid/flagged/recovery while retaining review leads and source rows', () => {
  const rows=book(); const before=structuredClone(rows); const result=analyseRows(rows);
  assert.equal(result.summary.paid_claims,2);assert.equal(result.summary.total_paid_zar,43000);
  assert.equal(result.summary.unknown_status_claims,3);assert.equal(result.summary.unknown_status_value_zar,27000);
  assert.equal(result.summary.flagged_paid_zar,43000);
  assert(result.findings.some(f=>f.claim_refs.includes('SYN-U')),'unknown still has timing review lead');
  const candidates=result.recovery_candidates.flatMap(c=>c.claims);assert(!candidates.includes('SYN-U')&&!candidates.includes('SYN-A')&&!candidates.includes('SYN-B')&&!candidates.includes('SYN-P'));
  for (const f of result.findings) if (f.evidence_rows.every(r=>claimStatusKind(r.status)==='unknown')) assert.equal(f.amount_flagged_zar,0);
  assert.deepEqual(rows,before,'source status is not rewritten');
});
test('report partitions unknown separately without pretending payment can be prevented or recovered', () => {
  const rows=book();const review=buildSixMonthReview(rows);const o=review.overview;
  assert.deepEqual(o.unknown,{count:3,value_zar:27000});assert.equal(o.paid.value_zar,43000);assert.equal(o.pending.value_zar,12000);assert.equal(o.rejected.value_zar,5000);
  assert.equal(o.paid.count+o.pending.count+o.rejected.count+o.unknown.count,rows.length);
  assert.equal(o.paid.value_zar+o.pending.value_zar+o.rejected.value_zar+o.unknown.value_zar,o.total_claim_value_zar);
  assert.equal(review.financial.paid_on_flagged_zar,43000);assert.equal(review.financial.pending_flagged_zar,12000);
  const uncertain=review.suspicious.filter(s=>['SYN-U','SYN-A','SYN-B'].includes(s.claim_ref));assert.equal(uncertain.length,3);
  assert(uncertain.every(s=>(s.status as string)==='unknown'&&classify(s).cls==='C'));
  const decisions=Object.fromEntries(uncertain.map(s=>[s.claim_ref,{outcome:'possible_fraud_open' as const,action:'escalate' as const,rationale:'Synthetic source check required',decided_at:'2026-06-11T00:00:00Z'}]));
  const events:LedgerEvent[]=uncertain.flatMap((s,i)=>['prevented','recovery_initiated'].map((type,j)=>({id:`SYN-E-${i}-${j}`,claim_ref:s.claim_ref,type:type as LedgerEvent['type'],amount_zar:1,evidence:'SYN-PROOF',recorded_by:'SYN-REVIEWER',at:'2026-06-11T00:00:00Z'})));
  const ledger=replayLedger(review,decisions,events);assert.equal(ledger.accepted.length,0);assert.equal(ledger.rejected.length,6);
  assert(review.overview.import_exceptions.some(w=>/unknown.*status|status.*unknown/i.test(w)));
});
test('missing status column warns and retains original rows without assuming paid or pending', () => {
  const {rows,report}=ingestCsvText('claim_ref,amount_zar\nSYN-1,100\nSYN-2,200\n','SYN-no-status.csv',parseCsv);
  assert(report.warnings.some(w=>/status/i.test(w)&&/not assumed paid/i.test(w)));
  assert(!report.warnings.some(w=>/every row counts as paid/i.test(w)));
  const result=analyseRows(rows);assert.equal(result.summary.paid_claims,0);assert.equal(result.summary.total_paid_zar,0);assert.equal(result.summary.unknown_status_claims,2);
  const reportView=buildSixMonthReview(rows,{ingest:report});assert.equal(reportView.overview.pending.count,0);assert.equal(reportView.overview.unknown.count,2);
});
test('status column with blanks and novel values warns without interpolating source text', () => {
  const marker='SYN-PRIVATE-STATUS';const {rows,report}=ingestCsvText(`claim_ref,amount_zar,status\nSYN-1,100,${marker}\nSYN-2,200,\nSYN-3,300,paid\n`,'SYN-status.csv',parseCsv);
  assert(report.warnings.some(w=>/2/.test(w)&&/unknown/i.test(w)));assert(!report.warnings.join(' ').includes(marker));assert.equal(rows[0].status,marker);
});

test('review panel renders unknown bucket distinctly, including conservative legacy-review fallback', async () => {
  const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');
  const {SixMonthReviewPanel}=await import('../../components/SixMonthReviewPanel');
  const review=buildSixMonthReview(book());
  const html=renderToStaticMarkup(createElement(SixMonthReviewPanel,{review,fileName:'SYN-status.csv'}));
  assert.match(html,/Unknown payment status/);assert.match(html,/not paid or pending/);assert.match(html,/unknown/);
  const legacy=structuredClone(review);delete (legacy.overview as any).unknown;
  const older=renderToStaticMarkup(createElement(SixMonthReviewPanel,{review:legacy,fileName:'SYN-legacy.csv'}));assert.match(older,/Not recorded in this review/);
});
