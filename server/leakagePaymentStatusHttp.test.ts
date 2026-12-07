import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import ExcelJS from 'exceljs';
import {jsPDF} from 'jspdf';
import {leakageRoutes} from './retrospectiveLeakage';
import {intakeRoutes} from './insurerIntake';

const headers=['claim_ref','insured_id','amount_zar','claim_date','policy_inception_date','status'];
const source=[['SYN-U','SYN-LIFE',9000,'2026-06-10','2026-06-01','unknown'],['SYN-A','SYN-LIFE',7000,'2026-06-10','2026-06-01','approved'],['SYN-P','SYN-LIFE',12000,'2026-06-10','2026-06-01','pending'],['SYN-D','SYN-LIFE',25000,'2026-06-10','2026-06-01','paid'],['SYN-S','SYN-LIFE',18000,'2026-06-10','2026-06-01','settled']];
async function fixture(run:(post:(route:string,body:unknown)=>Promise<any>)=>Promise<void>) {
  const app=express();app.use(express.json());app.use('/leakage',leakageRoutes());app.use('/intake',intakeRoutes().router);
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${(server.address() as any).port}`;
  try {await run(async (route,body)=>{const response=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});const result=await response.json();assert.equal(response.status,200,JSON.stringify(result));return result;});}
  finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
}
function check(result:any,review:boolean) {
  assert.equal(result.summary.claims_analysed,5);assert.equal(result.summary.paid_claims,2);assert.equal(result.summary.total_paid_zar,43000);
  assert.equal(result.summary.unknown_status_claims,2);assert.equal(result.summary.unknown_status_value_zar,16000);
  assert(result.ingest_report.warnings.some((w:string)=>/unknown payment status/.test(w)));
  const evidence=result.findings.flatMap((f:any)=>f.evidence_rows);
  assert(evidence.some((r:any)=>r.claim_ref==='SYN-U'&&r.status==='unknown'));assert(evidence.some((r:any)=>r.claim_ref==='SYN-A'&&r.status==='approved'));
  assert(!result.recovery_candidates.some((c:any)=>c.claims.some((ref:string)=>['SYN-U','SYN-A','SYN-P'].includes(ref))));
  if(review){assert.deepEqual(result.review.overview.unknown,{count:2,value_zar:16000});assert.deepEqual(result.review.overview.pending,{count:1,value_zar:12000});assert.equal(result.review.financial.paid_on_flagged_zar,43000);assert.equal(result.review.financial.pending_flagged_zar,12000);}
}
test('real CSV route retains unknown source labels and excludes them from paid/report/recovery values',()=>fixture(async post=>{
  check(await post('/leakage/analyse',{file_name:'SYN-status.csv',csv:[headers,...source].map(r=>r.join(',')).join('\n')}),true);
}));
test('real XLSX route uses the same conservative status classifier',()=>fixture(async post=>{
  const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('SYNTHETIC');sheet.addRow(headers);source.forEach(row=>sheet.addRow(row));
  check(await post('/leakage/analyse-file',{file_name:'SYN-status.xlsx',content_base64:Buffer.from(await book.xlsx.writeBuffer()).toString('base64')}),true);
}));
test('real text-PDF intake uses the same conservative status classifier',()=>fixture(async post=>{
  const pdf=new jsPDF();pdf.setFontSize(8);[headers,...source].forEach((row,i)=>pdf.text(row.join(' | '),10,20+i*10));
  const result=await post('/intake/file',{file_name:'SYN-status.pdf',content_base64:Buffer.from(pdf.output('arraybuffer')).toString('base64')});check(result,false);assert.equal(result.format,'pdf-text');
}));
test('real CSV without a status column reports unknown, not implicit paid',()=>fixture(async post=>{
  const result=await post('/leakage/analyse',{file_name:'SYN-no-status.csv',csv:'claim_ref,amount_zar\nSYN-1,123\nSYN-2,456\n'});
  assert.equal(result.summary.paid_claims,0);assert.equal(result.summary.total_paid_zar,0);assert.equal(result.summary.unknown_status_claims,2);assert.deepEqual(result.review.overview.unknown,{count:2,value_zar:579});assert.equal(result.review.overview.pending.count,0);
}));

const conflicting=[['SYN-CONFLICT','SYN-LIFE',25000,'2026-06-10','2026-06-01','paid'],['SYN-CONFLICT','SYN-LIFE',25000,'2026-06-10','2026-06-01','pending']];
function conflictCheck(result:any,withReview:boolean){
  assert.equal(result.summary.conflicting_payment_status_claims,1);assert.equal(result.summary.claims_analysed,2);assert.equal(result.summary.total_paid_zar,25000);assert.equal(result.summary.flagged_paid_zar,0);assert.deepEqual(result.recovery_candidates,[]);
  const rows=result.findings.find((f:any)=>f.rule==='Possible duplicate payment').evidence_rows;assert.deepEqual(rows.map((r:any)=>r.status).sort(),['paid','pending']);
  if(withReview){assert.equal(result.review.suspicious[0].status,'unknown');assert.equal(result.review.suspicious[0].payment_status_conflict,true);assert.deepEqual(result.review.suspicious[0].source_status_kinds,['paid','pending']);assert.equal(result.review.financial.paid_on_flagged_zar,0);assert.equal(result.review.financial.pending_flagged_zar,0);}
}
test('CSV conflict is held for reconciliation in both source orders at the actual route',()=>fixture(async post=>{
  for(const rows of [conflicting,[...conflicting].reverse()])conflictCheck(await post('/leakage/analyse',{file_name:'SYN-conflict.csv',csv:[headers,...rows].map(r=>r.join(',')).join('\n')}),true);
}));
test('Excel conflict retains source rows while withholding inferred financial positions',()=>fixture(async post=>{
  const book=new ExcelJS.Workbook();const sheet=book.addWorksheet('SYNTHETIC');sheet.addRow(headers);conflicting.forEach(r=>sheet.addRow(r));conflictCheck(await post('/leakage/analyse-file',{file_name:'SYN-conflict.xlsx',content_base64:Buffer.from(await book.xlsx.writeBuffer()).toString('base64')}),true);
}));
test('text-PDF conflict cannot create a recovery candidate through the intake route',()=>fixture(async post=>{
  const pdf=new jsPDF();pdf.setFontSize(8);[headers,...conflicting].forEach((r,i)=>pdf.text(r.join(' | '),10,20+i*10));conflictCheck(await post('/intake/file',{file_name:'SYN-conflict.pdf',content_base64:Buffer.from(pdf.output('arraybuffer')).toString('base64')}),false);
}));
