import test from 'node:test';
import assert from 'node:assert/strict';
import {applyLedger,ledgerByMonth,replayLedger,type LedgerEvent} from './claimLedger';
import type {Decisions,SixMonthReview,SuspiciousClaim} from './sixMonthReview';
const claim=(amount:number,ref='SYN-PAID',status:SuspiciousClaim['status']='paid')=>({claim_ref:ref,status,amount_zar:amount,risk_tier:'High'}) as SuspiciousClaim;
const review=(claims=[claim(1)])=>({suspicious:claims,financial:{}}) as SixMonthReview;
const decisions:Decisions=Object.fromEntries(['SYN-PAID','SYN-PENDING','SYN-OTHER'].map(ref=>[ref,{outcome:'duplicate_payment',action:'reject',rationale:'SYN source review',decided_at:'2026-11-01T00:00:00Z'}]));
const event=(amount:number,type:LedgerEvent['type']='recovery_initiated',id='SYN-E',ref='SYN-PAID'):LedgerEvent=>({id,claim_ref:ref,type,amount_zar:amount,transaction_ref:'SYN-RECEIPT:'+id,evidence:'SYN original record',recorded_by:'SYN reviewer',at:'2026-11-02T00:00:00Z'});
for(const value of [0.001,0.005,0.009,1.001,0.1+0.2,NaN,Infinity,-1,0,Number.MAX_VALUE])test(`reject non-cent/non-positive/unsafe event amount ${value} without rewriting it`,()=>{
  const events=[event(value)];const before=structuredClone(events);const result=replayLedger(review([claim(100)]),decisions,events);
  assert.equal(result.accepted.length,0);assert.equal(result.rejected.length,1);assert.match(result.rejected[0].reason,/cent|amount|range/i);assert.equal(result.totals.gross_recorded_zar,0);assert.deepEqual(events,before);assert.equal(applyLedger(review(),result).financial.recovery_initiated_zar,null);
});
test('subcent fragments cannot manufacture a cent through per-event rounding',()=>{
  const result=replayLedger(review(),decisions,Array.from({length:20},(_,i)=>event(0.006,'recovery_initiated','SYN-'+i)));
  assert.equal(result.accepted.length,0);assert.equal(result.totals.recovery_initiated_zar,0);assert.equal(result.rejected.length,20);
});
for(const value of [NaN,Infinity,0,-1,0.005,Number.MAX_VALUE])test(`invalid claim ceiling ${value} cannot authorize a valid event`,()=>{
  const result=replayLedger(review([claim(value)]),decisions,[event(0.01)]);assert.equal(result.accepted.length,0);assert.match(result.rejected[0].reason,/claim.*cent|claim.*amount|claim.*range/i);
});
test('ordinary decimal cents retain exact stage limits, full chain and monthly agreement',()=>{
  const events=[event(0.1,'recovery_initiated','SYN-1'),event(0.2,'recovery_initiated','SYN-2'),event(0.3,'cash_received','SYN-3'),event(0.3,'bank_reconciled','SYN-4'),event(0.01,'recovery_initiated','SYN-5')];
  const result=replayLedger(review([claim(0.3)]),decisions,events);assert.equal(result.accepted.length,4);assert.equal(result.rejected.length,1);assert.equal(result.totals.recovery_initiated_zar,0.3);assert.equal(result.totals.creditable_zar,0.3);assert.equal(result.totals.gross_recorded_zar,0.9);assert.equal(ledgerByMonth(result.accepted)[0].recovery_initiated_zar,0.3);assert.equal(ledgerByMonth(result.accepted)[0].creditable_zar,0.3);
});
test('pending prevention uses cent precision too',()=>{
  const result=replayLedger(review([claim(0.29,'SYN-PENDING','pending')]),decisions,[event(0.29,'prevented','SYN-1','SYN-PENDING'),event(0.001,'prevented','SYN-2','SYN-PENDING')]);assert.equal(result.accepted.length,1);assert.equal(result.totals.prevented_zar,0.29);
});
test('gross portfolio overflow holds the whole computed ledger rather than publishing rounded partial money',()=>{
  const value=50000000000000;const r=review([claim(value),claim(value,'SYN-OTHER')]);const events=[event(value),event(value,'recovery_initiated','SYN-E2','SYN-OTHER')];
  for(const input of [events,[...events].reverse()]){const result=replayLedger(r,decisions,input);assert.equal(result.accepted.length,0);assert.equal(result.rejected.length,2);assert(result.rejected.every(e=>/range|precision/i.test(e.reason)));assert.equal(result.totals.gross_recorded_zar,0);assert.equal(applyLedger(r,result).financial.recovery_initiated_zar,null);assert.deepEqual(ledgerByMonth(result.accepted),[]);}
});
test('monthly helper never silently rounds malformed direct inputs',()=>{
  assert.throws(()=>ledgerByMonth([event(0.005)]),/cent|range/i);
});

test('all four stages reject fractional cents, including after a healthy chain',()=>{
  const base=[event(1,'recovery_initiated','SYN-I'),event(1,'cash_received','SYN-C')];
  for(const type of ['prevented','recovery_initiated','cash_received','bank_reconciled'] as const){
    const result=replayLedger(review(),decisions,[...base,event(0.005,type,'SYN-BAD')]);assert(!result.accepted.some(e=>e.id==='SYN-BAD'));assert.match(result.rejected.find(e=>e.event.id==='SYN-BAD')!.reason,/whole cents/);assert.equal(result.totals.creditable_zar,0);
  }
});
test('precision loss below the safe-integer bound also holds all computed amounts',()=>{
  const value=35184372088832;const events=[event(value),event(value,'recovery_initiated','SYN-2'),event(0.01,'recovery_initiated','SYN-3')];
  const result=replayLedger(review([claim(70368744177664.02)]),decisions,events);assert.equal(result.accepted.length,0);assert.equal(result.rejected.length,3);assert(result.rejected.every(e=>/precision/.test(e.reason)));assert.deepEqual(result.per_claim,{});
});
test('exact monthly precision is checked even when the overall portfolio number roundtrips',()=>{
  const value=35184372088832;const events=[event(value),event(value,'recovery_initiated','SYN-2'),event(0.01,'recovery_initiated','SYN-3'),{...event(0.01,'recovery_initiated','SYN-4'),at:'2026-12-02T00:00:00Z'}];
  const result=replayLedger(review([claim(70368744177664.02)]),decisions,events);assert.equal(result.accepted.length,0);assert.equal(result.rejected.length,4);assert.equal(result.totals.gross_recorded_zar,0);
});
test('numeric boundary does not coerce runtime string/null/boolean inputs or round a floating artifact',async()=>{
  const {ledgerCents,ledgerZar}=await import('./ledgerMoney');
  for(const value of ['1',true,null,undefined,{},0.1+0.2])assert.equal(ledgerCents(value),null);
  for(const cents of [1n,10n,29n,30n,101n,123456789n,5000000000000000n])assert.equal(ledgerCents(ledgerZar(cents)),cents);
  assert.equal(ledgerZar(0n),0);assert.throws(()=>ledgerZar(-1n),RangeError);assert.throws(()=>ledgerZar(9007199254740992n),RangeError);assert.throws(()=>ledgerZar(7036874417766401n),RangeError);
  assert.equal(ledgerCents(JSON.parse(JSON.stringify(0.29))),29n);
});
test('retained fractional events are visibly held by the actual review panel and not overwritten',async()=>{
  const {createElement}=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');const {SixMonthReviewPanel}=await import('../../components/SixMonthReviewPanel');const {buildSixMonthReview}=await import('./sixMonthReview');
  const r=buildSixMonthReview([{claim_ref:'SYN-PAID',status:'paid',amount_zar:'1',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}]);const original=JSON.stringify([event(0.005)]);const storage=new Map([['claimtrace-six-month-ledger:SYN-cent.csv',original],['claimtrace-six-month-decisions:SYN-cent.csv',JSON.stringify(decisions)]]);const before=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>storage.get(key)??null,setItem:()=>{throw Error('Read-only rendering must not rewrite retained events');}}});
  try{const html=renderToStaticMarkup(createElement(SixMonthReviewPanel,{review:r,fileName:'SYN-cent.csv'}));assert.match(html,/1 ledger records are excluded from totals/);assert.match(html,/Event amount must be positive whole cents/);assert.match(html,/Not recorded yet/);assert.equal(storage.get('claimtrace-six-month-ledger:SYN-cent.csv'),original);}finally{if(before)Object.defineProperty(globalThis,'localStorage',before);else Reflect.deleteProperty(globalThis,'localStorage');}
});
test('portfolio and serialized monthly/report totals stay numeric and cent exact across claims',()=>{
  const result=replayLedger(review([claim(0.1),claim(0.2,'SYN-OTHER')]),decisions,[event(0.1),event(0.2,'recovery_initiated','SYN-E2','SYN-OTHER')]);assert.equal(result.rejected.length,0);assert.equal(result.totals.recovery_initiated_zar,0.3);assert.equal(result.totals.gross_recorded_zar,0.3);assert.equal(ledgerByMonth(result.accepted)[0].recovery_initiated_zar,0.3);assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
});
test('largest canonical numeric cents within supported safe range remain usable when totals fit',()=>{
  const value=90071992547409.9;const result=replayLedger(review([claim(value)]),decisions,[event(value)]);assert.equal(result.rejected.length,0);assert.equal(result.accepted.length,1);assert.equal(result.totals.gross_recorded_zar,value);assert.equal(ledgerByMonth(result.accepted)[0].recovery_initiated_zar,value);
});
