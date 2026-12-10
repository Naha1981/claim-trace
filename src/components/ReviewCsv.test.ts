import test from'node:test';import assert from'node:assert/strict';
import{flaggedClaimsCsv}from'./SixMonthReviewPanel';
import{managerFlaggedClaimsCsv,reviewCsvCell}from'./reviewCsv';
import{buildSixMonthReview,type SuspiciousClaim}from'../lib/engine/sixMonthReview';
import{parseCsv}from'../lib/engine/leakageEngine';
const source=buildSixMonthReview([{claim_ref:'SYN-A',insured_id:'SYN-life',status:'paid',amount_zar:'100',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}]).suspicious[0];
const dangerous=['=1+1','+1+1','-1+1','@SUM(1,2)',' =1+1','\tSYN-tab','\rSYN-return','\nSYN-line',' \t=1+1','\uFEFF=1+1','\u0000=1+1','＝1+1','＋1+1','－1+1','＠SUM(1,2)'];
const exporters={scan:flaggedClaimsCsv,manager:managerFlaggedClaimsCsv};
for(const[name,exportCsv]of Object.entries(exporters)){
 for(const text of dangerous)test(`${name} CSV presents spreadsheet-sensitive text as literal text ${JSON.stringify(text)}`,()=>{
  const claim:SuspiciousClaim={...source,claim_ref:text,policy_ref:text,product:text,recommended_next_step:text,rules:[text],decision:{outcome:'duplicate_payment',action:'reject',rationale:text,decided_at:'2026-11-01T00:00:00Z'}};const before=structuredClone(claim);const table=parseCsv(exportCsv([claim]));assert.equal(table.length,2);const cell=(heading:string)=>table[1][table[0].indexOf(heading)];for(const h of['claim_ref','product','rules',name==='scan'?'decision_rationale':'reason',...(name==='scan'?['policy_ref','recommended_next_step']:[])])assert.equal(cell(h),"'"+text,h);assert.deepEqual(claim,before);
 });
 test(`${name} CSV quotes bare CR, line feeds, comma and quotes without introducing rows or columns`,()=>{
  const text='SYN one\rtwo\nthree, "four"';const table=parseCsv(exportCsv([{...source,claim_ref:text}]));assert.equal(table.length,2);assert.equal(table[1].length,table[0].length);assert.equal(table[1][0],text);assert(exportCsv([{...source,claim_ref:'SYN-one\rtwo'}]).includes('"SYN-one\rtwo"'));
 });
 test(`${name} CSV preserves normal exact identifiers, numeric amounts, column order and empty export header`,()=>{
  const rows=[{...source,claim_ref:'000123-SYN',amount_zar:-12.5,decision:undefined},{...source,claim_ref:"'=SYN-already-text",amount_zar:100,decision:undefined}];const table=parseCsv(exportCsv(rows));assert.equal(table.length,3);assert.equal(table[1][0],'000123-SYN');assert.equal(table[2][0],"'=SYN-already-text");assert.equal(table[1][table[0].indexOf('amount_zar')],'-12.5');assert.equal(table[1][table[0].indexOf(name==='scan'?'decision_rationale':'reason')],'');assert.deepEqual(parseCsv(exportCsv([])),[table[0]]);assert.equal(table[0].join(','),name==='scan'?'claim_ref,policy_ref,product,status,amount_zar,claim_date,risk_tier,risk_score,rules,review_status,decision_outcome,decision_action,decision_rationale,recommended_next_step,payment_status_conflict,source_status_kinds,policy_age_days,policy_age_band':'claim_ref,product,status,amount_zar,risk_tier,rules,review_status,decision,reason');
 });
}

test('review CSV cell quotes after text neutralisation and leaves numeric types numeric',()=>{
 assert.equal(reviewCsvCell('=SUM(1,"2")'),`"'=SUM(1,""2"")"`);
 assert.equal(reviewCsvCell(-12.5),'-12.5');assert.equal(reviewCsvCell('-12.5'),"'-12.5");
 assert.equal(reviewCsvCell('SYN plain'),'SYN plain');assert.equal(reviewCsvCell('SYN\rline'),'"SYN\rline"');
});
