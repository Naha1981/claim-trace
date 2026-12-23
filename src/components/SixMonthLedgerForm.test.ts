import test from 'node:test';
import assert from 'node:assert/strict';
import React,{act} from 'react';
import {JSDOM} from 'jsdom';
import {SixMonthReviewPanel} from './SixMonthReviewPanel';
import {buildSixMonthReview,type Decisions} from '../lib/engine/sixMonthReview';
import {replayLedger,type LedgerEvent} from '../lib/engine/claimLedger';
const fileA='SYN-A.csv',fileB='SYN-B.csv';
const key=(file:string)=>'claimtrace-six-month-ledger:'+file;
const dkey=(file:string)=>'claimtrace-six-month-decisions:'+file;
const decisions:Decisions={'SYN-PAID':{outcome:'duplicate_payment',action:'reject',rationale:'SYN original source reviewed',decided_at:'2026-11-01T00:00:00Z'}};
const review=buildSixMonthReview([{claim_ref:'SYN-PAID',insured_id:'SYN-LIFE',status:'paid',amount_zar:'1000',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}]);
const event=(id:string,amount=100):LedgerEvent=>({id,claim_ref:'SYN-PAID',type:'recovery_initiated',amount_zar:amount,evidence:'SYN original demand',recorded_by:'SYN reviewer',at:'2026-11-01T01:00:00Z'});
async function setup(seed:Record<string,string>={},strict=false){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://example.test'});const saved=new Map<string,PropertyDescriptor|undefined>();
 for(const [k,v] of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,localStorage:dom.window.localStorage,IS_REACT_ACT_ENVIRONMENT:true})){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
 for(const [k,v] of Object.entries({[dkey(fileA)]:JSON.stringify(decisions),[dkey(fileB)]:JSON.stringify(decisions),...seed}))dom.window.localStorage.setItem(k,v);
 const container=dom.window.document.getElementById('root')!;const {createRoot}=await import('react-dom/client');const root=createRoot(container);
 const render=async(file=fileA)=>{const panel=React.createElement(SixMonthReviewPanel,{review,fileName:file});await act(async()=>root.render(strict?React.createElement(React.StrictMode,null,panel):panel));};
 const input=(name:string)=>{const el=container.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${name}"]`);assert(el,`Missing input ${name}`);return el;};
 const set=async(name:string,value:string)=>{const el=input(name);await act(async()=>{const proto=el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new dom.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});};
 const submit=async()=>{const form=input('Event amount').closest('form')!;await act(async()=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));};
 const fill=async(type:LedgerEvent['type'],amount='60',transaction?:string)=>{await set('Claim reference for the event','SYN-PAID');await set('Event type',type);await set('Event amount',amount);await set('Event evidence','SYN original receipt proof');await set('Event recorded by','SYN reviewer');if(transaction!==undefined)await set('Event transaction reference',transaction);};
 const events=(file=fileA)=>JSON.parse(dom.window.localStorage.getItem(key(file))??'[]') as LedgerEvent[];
 return{container,dom,render,input,set,submit,fill,events,close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}};
}
async function fixture(seed:Record<string,string>,run:(f:Awaited<ReturnType<typeof setup>>)=>Promise<void>,strict=false){const f=await setup(seed,strict);try{await run(f);}finally{await f.close();}}

test('scan money form requires a separate transaction reference for receipt/bank stages only',()=>fixture({},async f=>{
 await f.render();for(const type of ['recovery_initiated','prevented','cash_received','bank_reconciled'] as const){await f.set('Event type',type);assert.equal((f.input('Event transaction reference') as HTMLInputElement).required,type==='cash_received'||type==='bank_reconciled');}assert.match(f.container.textContent!,/source namespace|source-namespaced/i);
}));
test('actual form records a complete chain with independent source refs, clears the draft and shows provenance',()=>fixture({},async f=>{
 await f.render();await f.fill('recovery_initiated','100');await f.submit();await f.fill('cash_received','60',' SYN-RECEIPT:001 ');await f.submit();assert.match(f.container.querySelector('[data-testid="event-msg"]')!.textContent!,/Event recorded/);assert.equal(f.input('Event transaction reference').value,'');await f.fill('bank_reconciled','40','SYN-BANK:LINE-01');await f.submit();
 const records=f.events();assert.equal(records.length,3);assert.equal(records[1].transaction_ref,'SYN-RECEIPT:001');assert.equal(records[2].transaction_ref,'SYN-BANK:LINE-01');assert.equal(records[1].evidence,'SYN original receipt proof');const result=replayLedger(review,decisions,records);assert.equal(result.rejected.length,0);assert.equal(result.totals.cash_received_zar,60);assert.equal(result.totals.creditable_zar,40);const table=f.container.querySelector('[data-testid="event-table"]')!;assert.match(table.textContent!,/Transaction reference/);assert.match(table.textContent!,/SYN-RECEIPT:001/);assert.match(table.textContent!,/SYN-BANK:LINE-01/);
}));
test('blank or unnamespaced source refs are refused without guessing from proof or altering retained entries',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-init')])},async f=>{
 await f.render();for(const ref of ['','receipt-only']){const before=f.dom.window.localStorage.getItem(key(fileA));await f.fill('cash_received','20',ref);await f.submit();assert.match(f.container.querySelector('[data-testid="event-msg"]')!.textContent!,/source-namespaced/);assert.equal(f.dom.window.localStorage.getItem(key(fileA)),before);assert.equal(f.input('Event transaction reference').value,ref);}
}));
test('new-id same-source receipt retry cannot overwrite or rebook an earlier receipt through the form',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-init'),{...event('SYN-cash',30),type:'cash_received',transaction_ref:'SYN-RECEIPT:001'}])},async f=>{
 await f.render();const before=f.dom.window.localStorage.getItem(key(fileA));await f.fill('cash_received','30','SYN-RECEIPT:001');await f.submit();assert.match(f.container.querySelector('[data-testid="event-msg"]')!.textContent!,/already recorded/);assert.equal(f.dom.window.localStorage.getItem(key(fileA)),before);assert.equal(replayLedger(review,decisions,f.events()).totals.cash_received_zar,30);
}));
test('legacy receipt lacking source identity remains held and unchanged, not backfilled from proof',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-init'),{...event('SYN-legacy',30),type:'cash_received'}])},async f=>{
 const before=f.dom.window.localStorage.getItem(key(fileA));await f.render();assert.match(f.container.textContent!,/source-namespaced/);assert.match(f.container.textContent!,/SYN-legacy/);assert.match(f.container.textContent!,/Not supplied/);assert.equal(f.dom.window.localStorage.getItem(key(fileA)),before);assert.equal(replayLedger(review,decisions,f.events()).totals.cash_received_zar,0);
}));
for(const strict of [false,true])test(`file switch reloads matching ledger/decisions and resets drafts before new writes (StrictMode ${strict})`,()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-A-init',100)]),[key(fileB)]:JSON.stringify([event('SYN-B-init',200)]),[dkey(fileB)]:JSON.stringify({})},async f=>{
 await f.render();await f.fill('cash_received','20','SYN-A:unsaved');const a=f.dom.window.localStorage.getItem(key(fileA));const b=f.dom.window.localStorage.getItem(key(fileB));await f.render(fileB);assert.equal(f.input('Event amount').value,'');assert.equal(f.input('Event transaction reference').value,'');assert(!f.container.querySelector('[data-testid="event-table"]'));assert.match(f.container.textContent!,/record a decision/);assert.equal(f.dom.window.localStorage.getItem(key(fileA)),a);assert.equal(f.dom.window.localStorage.getItem(key(fileB)),b);
 await f.render(fileA);assert.equal(f.events()[0].id,'SYN-A-init');assert.equal(f.input('Event amount').value,'');await f.fill('cash_received','20','SYN-A:receipt');await f.submit();assert.equal(f.events().length,2);assert.equal(f.events()[1].transaction_ref,'SYN-A:receipt');assert.equal(f.dom.window.localStorage.getItem(key(fileB)),b);
},strict));
test('switching between files with the same claim ref appends only the new file original ledger',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-A-init',100)]),[key(fileB)]:JSON.stringify([event('SYN-B-init',200)])},async f=>{
 await f.render();const original=f.dom.window.localStorage.getItem(key(fileA));await f.render(fileB);await f.fill('cash_received','60','SYN-B:receipt');await f.submit();assert.equal(f.dom.window.localStorage.getItem(key(fileA)),original);assert.equal(f.events(fileB).length,2);assert.equal(f.events(fileB)[0].id,'SYN-B-init');assert.equal(f.events(fileB)[1].transaction_ref,'SYN-B:receipt');assert.equal(replayLedger(review,decisions,f.events(fileB)).totals.recovery_initiated_zar,200);
}));
test('fractional cents remain refused by the form without changing healthy source records',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-init')])},async f=>{
 await f.render();const original=f.dom.window.localStorage.getItem(key(fileA));await f.fill('cash_received','0.005','SYN:receipt');await f.submit();assert.match(f.container.querySelector('[data-testid="event-msg"]')!.textContent!,/whole cents/);assert.equal(f.dom.window.localStorage.getItem(key(fileA)),original);
}));
test('file switch cannot present another file recovery amount when exact claim refs overlap',()=>fixture({[key(fileA)]:JSON.stringify([event('SYN-A-init',100)]),[key(fileB)]:JSON.stringify([event('SYN-B-init',200)])},async f=>{
 await f.render();await f.render(fileB);const records=f.container.querySelector('[data-testid="event-table"]')!;assert(records);assert.match(records.textContent!,/200/);assert.doesNotMatch(records.textContent!,/100/);
}));


test('six-month ledger does not call creditable value Saved',()=>fixture({},async f=>{await f.render();assert.match(f.container.textContent!,/Creditable value recorded/);assert.match(f.container.textContent!,/separate from the dashboard’s Saved figure/);assert.doesNotMatch(f.container.textContent!,/Counted as saved/)}));
