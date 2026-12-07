import test from 'node:test';import assert from 'node:assert/strict';import React,{act} from 'react';import {JSDOM} from 'jsdom';
import {SixMonthReviewPanel} from './SixMonthReviewPanel';import {buildSixMonthReview,type Decisions} from '../lib/engine/sixMonthReview';
const file='SYN-decision.csv',dk='claimtrace-six-month-decisions:'+file,ek='claimtrace-six-month-ledger:'+file;
const decision={outcome:'possible_fraud_open' as const,action:'escalate' as const,rationale:'SYN source checked',decided_at:'2026-11-01T00:00:00Z'};
const review=buildSixMonthReview(['SYN-A','SYN-B'].map((claim_ref,i)=>({claim_ref,insured_id:'SYN-life-'+i,status:i?'pending':'paid',amount_zar:'100',claim_date:'2026-11-02',policy_inception_date:'2026-11-01'})));
async function setup(mode='ok',raw='{}'){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://example.test'});const saved=new Map<string,PropertyDescriptor|undefined>();const storage=new Map([[dk,raw],[ek,'[]']]);let fault=mode,decisionWrites=0,eventWrites=0;
 const local={getItem:(k:string)=>{if(k===ek&&fault==='ledger-read')throw Error('SYN-private-ledger-detail');if(k===dk&&fault==='read')throw Error('SYN-private-read-detail');return storage.get(k)??null;},setItem:(k:string,v:string)=>{if(k===ek){eventWrites++;if(fault==='ledger-write')throw Error('SYN-private-ledger-write');}if(k===dk){decisionWrites++;if(fault==='throw')throw Error('SYN-private-write-detail');if(fault==='drop')return;if(fault==='uncertain'){storage.set(k,v);fault='read';return;}}storage.set(k,v);}};
 for(const[k,v]of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,localStorage:local,IS_REACT_ACT_ENVIRONMENT:true})){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
 const container=dom.window.document.getElementById('root')!;const{createRoot}=await import('react-dom/client');const root=createRoot(container);const render=async(source=review)=>act(async()=>root.render(React.createElement(SixMonthReviewPanel,{review:source,fileName:file})));
 const input=(name:string)=>{const el=container.querySelector<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>(`[aria-label="${name}"]`);assert(el,name);return el;};
 const set=async(name:string,v:string)=>{const el=input(name);const proto=el.tagName==='TEXTAREA'?dom.window.HTMLTextAreaElement.prototype:el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,v);el.dispatchEvent(new dom.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});};
 const click=async(text:string)=>{const b=[...container.querySelectorAll('button')].find(b=>b.textContent===text);assert(b,text);await act(async()=>b.click());};
 const open=async()=>{const b=container.querySelector<HTMLButtonElement>('button[aria-label^="Claim SYN-A,"]');assert(b);await act(async()=>b.click());};
 const submit=async()=>act(async()=>input('Reason for SYN-A').closest('form')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
 return{container,storage,render,input,set,click,open,submit,fault:(v:string)=>{fault=v;},writes:()=>({decisions:decisionWrites,events:eventWrites}),close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}};
}
async function fixture(mode:string,run:(f:Awaited<ReturnType<typeof setup>>)=>Promise<void>,raw?:string){const f=await setup(mode,raw);try{await run(f);}finally{await f.close();}}
for(const mode of ['throw','drop'])test(`decision ${mode} save failure keeps source bytes, draft and awaiting state and blocks money writes`,()=>fixture(mode,async f=>{
 await f.render();await f.open();await f.set('Reason for SYN-A','SYN drafted objective reason');await f.submit();assert.equal(f.storage.get(dk),'{}');assert.equal(f.input('Reason for SYN-A').value,'SYN drafted objective reason');assert.doesNotMatch(f.container.textContent!,/Saved \d/);assert.match(f.container.textContent!,/decision save could not be verified/i);assert.doesNotMatch(f.container.textContent!,/SYN-private/);const record=[...f.container.querySelectorAll('button')].find(b=>b.textContent==='Record event')!;assert(record.disabled);f.fault('ok');await f.submit();assert.equal(f.writes().decisions,1);
}));
test('uncertain decision write is held without rollback, automatic retry or money eligibility from draft',()=>fixture('uncertain',async f=>{
 await f.render();await f.open();await f.set('Reason for SYN-A','SYN drafted objective reason');await f.submit();const written=f.storage.get(dk);assert.equal(Object.keys(JSON.parse(written!)).length,1);assert.doesNotMatch(f.container.textContent!,/Saved \d/);assert.match(f.container.textContent!,/stored records may have changed/i);f.fault('ok');await f.submit();assert.equal(f.writes().decisions,1);assert.equal(f.storage.get(dk),written);assert.equal(f.input('Reason for SYN-A').value,'SYN drafted objective reason');
}));
for(const raw of ['{bad-json','null','[]','{"SYN-A":null}',JSON.stringify({'SYN-A':{...decision,outcome:'unreviewed-label'}}),JSON.stringify({'SYN-A':{...decision,action:'dispatch'}})])test(`unreadable decision envelope ${raw} cannot become editable default approvals`,()=>fixture('ok',async f=>{
 await f.render();assert.match(f.container.textContent!,/decisions could not be read/i);await f.open();await f.set('Reason for SYN-A','SYN safe draft');await f.submit();assert.equal(f.storage.get(dk),raw);assert.equal(f.writes().decisions,0);assert([...f.container.querySelectorAll('button')].find(b=>b.textContent==='Record event')!.disabled);
},raw));
test('denied decision read blocks both review mutation and money without exposing browser details',()=>fixture('read',async f=>{
 await f.render();assert.match(f.container.textContent!,/decisions could not be read/i);assert.doesNotMatch(f.container.textContent!,/SYN-private/);f.fault('ok');await f.open();await f.set('Reason for SYN-A','SYN safe draft');await f.submit();assert.deepEqual(f.writes(),{decisions:0,events:0});
}));
test('failed decision clear retains original decision and acknowledged money basis',()=>fixture('throw',async f=>{
 await f.render();await f.open();await f.click('Clear decision');assert.deepEqual(JSON.parse(f.storage.get(dk)!),{'SYN-A':decision});assert.match(f.container.textContent!,/decision save could not be verified/i);assert(f.container.textContent!.includes('Saved '));
},JSON.stringify({'SYN-A':decision})));
test('healthy decision save retains original refs and verified values',()=>fixture('ok',async f=>{
 await f.render();await f.open();await f.set('Reason for SYN-A','SYN objective reason checked');await f.submit();const records=JSON.parse(f.storage.get(dk)!) as Decisions;assert.equal(records['SYN-A'].rationale,'SYN objective reason checked');assert.equal(records['SYN-A'].action,'escalate');assert.match(f.container.textContent!,/Saved \d/);assert.deepEqual(f.writes(),{decisions:1,events:0});
}));
test('decision failure after sample-ledger acknowledgment is visibly partial, never sample success',()=>fixture('throw',async f=>{
 await f.render();await f.click('Load SAMPLE events');assert.equal(f.storage.get(dk),'{}');assert.equal(f.writes().events,1);assert.notEqual(f.storage.get(ek),'[]');assert.match(f.container.textContent!,/decision save could not be verified/i);assert.doesNotMatch(f.container.querySelector('[data-testid="event-msg"]')?.textContent??'',/^SAMPLE events loaded/);
}));
for(const mode of ['ledger-read','ledger-write'])test(`${mode} hold also blocks decision mutations without a success receipt`,()=>fixture(mode,async f=>{
 await f.render();if(mode==='ledger-write')await f.click('Load SAMPLE events');await f.open();await f.set('Reason for SYN-A','SYN safe draft');await f.submit();assert.equal(f.writes().decisions,0);assert.equal(f.storage.get(dk),'{}');assert.doesNotMatch(f.container.textContent!,/Saved \d/);assert([...f.container.querySelectorAll('button')].find(b=>b.textContent==='Save decision')!.disabled);
}));
test('decision index never inherits approval from Object.prototype reference names',()=>fixture('ok',async f=>{
 const source={...review,suspicious:review.suspicious.map((s,i)=>({...s,claim_ref:i?'__proto__':'constructor'}))};await f.render(source);assert.equal(f.container.querySelectorAll('button[aria-label^="Claim "]').length,2);assert.match(f.container.textContent!,/Awaiting human decision/);assert.doesNotMatch(f.container.textContent!,/Saved \d/);assert.deepEqual(f.writes(),{decisions:0,events:0});
}));
test('recognized retained outcomes remain readable and are never rewritten on mount',async()=>{
 for(const outcome of ['confirmed_fraud','possible_fraud_open','administrative_error','duplicate_payment','policy_administration_error','recoverable_overpayment','unsubstantiated'] as const){const raw=JSON.stringify({'SYN-A':{...decision,outcome}});await fixture('ok',async f=>{await f.render();await f.open();assert(!f.container.querySelector('[data-testid="decision-storage-error"]'));assert.match(f.container.textContent!,/Saved \d/);assert.equal(f.storage.get(dk),raw);assert.deepEqual(f.writes(),{decisions:0,events:0});},raw);}
});
