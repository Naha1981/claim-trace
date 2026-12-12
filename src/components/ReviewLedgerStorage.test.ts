import test from 'node:test';import assert from 'node:assert/strict';import React,{act} from 'react';import {JSDOM} from 'jsdom';
import {SixMonthReviewPanel} from './SixMonthReviewPanel';import {buildSixMonthReview,type Decisions} from '../lib/engine/sixMonthReview';import type {LedgerEvent} from '../lib/engine/claimLedger';
const file='SYN-save.csv',ek='claimtrace-six-month-ledger:'+file,dk='claimtrace-six-month-decisions:'+file;
const decisions:Decisions={'SYN-PAID':{outcome:'duplicate_payment',action:'reject',rationale:'SYN original source reviewed',decided_at:'2026-11-01T00:00:00Z'}};
const events:LedgerEvent[]=[{id:'SYN-init',claim_ref:'SYN-PAID',type:'recovery_initiated',amount_zar:100,evidence:'SYN original demand',recorded_by:'SYN reviewer',at:'2026-11-01T01:00:00Z'}];
const review=buildSixMonthReview([{claim_ref:'SYN-PAID',status:'paid',insured_id:'SYN-LIFE',amount_zar:'1000',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'}]);
async function setup(mode='ok',raw=JSON.stringify(events)){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://example.test'});const saved=new Map<string,PropertyDescriptor|undefined>();const storage=new Map([[ek,raw],[dk,JSON.stringify(decisions)]]);let fault=mode,writes=0;
 const local={getItem:(k:string)=>{if(k===ek&&fault==='read')throw Error('SYN-private-browser-detail');return storage.get(k)??null;},setItem:(k:string,v:string)=>{if(k===ek){writes++;if(fault==='throw')throw Error('SYN-private-quota-detail');if(fault==='drop')return;if(fault==='uncertain'){storage.set(k,v);fault='read';return;}}storage.set(k,v);}};
 for(const[k,v]of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,localStorage:local,IS_REACT_ACT_ENVIRONMENT:true})){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
 const container=dom.window.document.getElementById('root')!;const{createRoot}=await import('react-dom/client');const root=createRoot(container);
 const render=async()=>act(async()=>root.render(React.createElement(SixMonthReviewPanel,{review,fileName:file})));
 const input=(name:string)=>{const el=container.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${name}"]`);assert(el,name);return el;};
 const set=async(name:string,v:string)=>{const el=input(name);await act(async()=>{Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype,'value')!.set!.call(el,v);el.dispatchEvent(new dom.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});};
 const fill=async()=>{for(const[n,v]of [['Claim reference for the event','SYN-PAID'],['Event type','cash_received'],['Event amount','30'],['Event transaction reference','SYN-RECEIPT:001'],['Event evidence','SYN original receipt'],['Event recorded by','SYN reviewer']])await set(n,v);};
 const submit=async()=>act(async()=>input('Event amount').closest('form')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
 const click=async(text:string)=>{const b=[...container.querySelectorAll('button')].find(b=>b.textContent===text);assert(b,text);await act(async()=>b.click());};
 return{container,storage,render,input,fill,submit,click,writes:()=>writes,fault:(v:string)=>{fault=v;},close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}};
}
async function fixture(mode:string,run:(f:Awaited<ReturnType<typeof setup>>)=>Promise<void>,raw?:string){const f=await setup(mode,raw);try{await run(f);}finally{await f.close();}}
for(const mode of ['throw','drop'])test(`failed ${mode} ledger write cannot report success, clear draft or advance money`,()=>fixture(mode,async f=>{
 await f.render();await f.fill();const before=f.storage.get(ek);await f.submit();assert.equal(f.storage.get(ek),before);assert.doesNotMatch(f.container.querySelector('[data-testid="event-msg"]')?.textContent??'',/^Event recorded/);assert.equal(f.input('Event amount').value,'30');assert.equal(f.input('Event transaction reference').value,'SYN-RECEIPT:001');assert.equal(f.container.querySelectorAll('[data-testid="event-table"] tbody tr').length,1);assert.match(f.container.textContent!,/could not be verified|cannot be verified/i);assert.doesNotMatch(f.container.textContent!,/SYN-private/);
}));
test('unverified write outcome preserves draft and blocks retry without guessing or rolling stored bytes back',()=>fixture('uncertain',async f=>{
 await f.render();await f.fill();await f.submit();const written=f.storage.get(ek);assert.equal(JSON.parse(written!).length,2);assert.equal(f.input('Event amount').value,'30');assert.match(f.container.textContent!,/reconcil/i);f.fault('ok');await f.submit();assert.equal(f.writes(),1);assert.equal(f.storage.get(ek),written);assert.equal(f.container.querySelectorAll('[data-testid="event-table"] tbody tr').length,1);
}));
test('failure latch blocks further money writes even if browser storage starts working again',()=>fixture('throw',async f=>{
 await f.render();await f.fill();await f.submit();f.fault('ok');await f.submit();assert.equal(f.writes(),1);assert.equal(f.storage.get(ek),JSON.stringify(events));assert.equal(f.input('Event evidence').value,'SYN original receipt');
}));
for(const raw of ['{bad-json','null','{}','[null]'])test(`unreadable ledger envelope ${raw} cannot silently become an editable empty ledger`,()=>fixture('ok',async f=>{
 await f.render();assert.match(f.container.textContent!,/could not be read|cannot be read/i);await f.fill();await f.submit();assert.equal(f.writes(),0);assert.equal(f.storage.get(ek),raw);assert.doesNotMatch(f.container.querySelector('[data-testid="event-msg"]')?.textContent??'',/^Event recorded/);
},raw));
test('denied ledger read blocks writes without exposing private browser exception text',()=>fixture('read',async f=>{
 await f.render();assert.match(f.container.textContent!,/could not be read|cannot be read/i);assert.doesNotMatch(f.container.textContent!,/SYN-private/);f.fault('ok');await f.fill();await f.submit();assert.equal(f.writes(),0);assert.equal(f.storage.get(ek),JSON.stringify(events));
}));
test('healthy save roundtrips, resets draft and can be reloaded with original identity',()=>fixture('ok',async f=>{
 await f.render();await f.fill();await f.submit();assert.equal(f.writes(),1);assert.equal(f.input('Event amount').value,'');const retained=JSON.parse(f.storage.get(ek)!);assert.equal(retained.length,2);assert.deepEqual(retained[0],events[0]);assert.equal(retained[1].transaction_ref,'SYN-RECEIPT:001');assert.match(f.container.querySelector('[data-testid="event-msg"]')!.textContent!,/^Event recorded/);
}));
test('failed clear retains the acknowledged ledger and never claims it was cleared',()=>fixture('throw',async f=>{
 await f.render();await f.click('Clear events');assert.equal(f.storage.get(ek),JSON.stringify(events));assert.equal(f.container.querySelectorAll('[data-testid="event-table"] tbody tr').length,1);assert.doesNotMatch(f.container.querySelector('[data-testid="event-msg"]')?.textContent??'',/^Events cleared/);assert.match(f.container.textContent!,/could not be verified/);
}));
test('failed sample event write does not replace decisions or claim a sample load succeeded',()=>fixture('throw',async f=>{
 await f.render();const before=f.storage.get(dk);await f.click('Load SAMPLE events');assert.equal(f.storage.get(ek),JSON.stringify(events));assert.equal(f.storage.get(dk),before);assert.doesNotMatch(f.container.querySelector('[data-testid="event-msg"]')?.textContent??'',/^SAMPLE events loaded/);
}));
test('held legacy receipts remain readable without a guessed source identity',()=>fixture('ok',async f=>{
 await f.render();assert.match(f.container.textContent!,/source-namespaced/);assert(!f.container.querySelector('[data-testid="ledger-storage-error"]'));assert.equal(f.writes(),0);
},JSON.stringify([...events,{...events[0],id:'SYN-old',type:'cash_received',amount_zar:10}])));
