import test from'node:test';import assert from'node:assert/strict';import React,{act}from'react';import{JSDOM}from'jsdom';import{parseReviewCost,ReviewCostForm,useReviewCostStorage}from'./ReviewCost';
const key='claimtrace-review-cost';
async function fixture(mode:string,run:(f:Awaited<ReturnType<typeof setup>>)=>Promise<void>,raw:string|null='10'){const f=await setup(mode,raw);try{await run(f);}finally{await f.close();}}
async function setup(mode:string,raw:string|null){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://example.test'});const saved=new Map<string,PropertyDescriptor|undefined>();let bytes=raw,fault=mode,writes=0;
 const local={getItem:(k:string)=>{assert.equal(k,key);if(fault==='read')throw Error('SYN-private-read');return bytes;},setItem:(k:string,v:string)=>{assert.equal(k,key);writes++;if(fault==='throw')throw Error('SYN-private-write');if(fault==='drop')return;bytes=v;if(fault==='uncertain')fault='read';if(fault==='mismatch')bytes='30';}};
 for(const[k,v]of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,localStorage:local,IS_REACT_ACT_ENVIRONMENT:true})){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
 const container=dom.window.document.getElementById('root')!;const{createRoot}=await import('react-dom/client');const root=createRoot(container);
 function Harness(){const{costText,reviewCostZar,costError,saveCost}=useReviewCostStorage();return React.createElement(React.Fragment,null,React.createElement('p',{'data-testid':'error'},costError),React.createElement('output',null,JSON.stringify(reviewCostZar)),React.createElement(ReviewCostForm,{costText,onSave:saveCost,disabled:Boolean(costError)}));}
 const render=async()=>act(async()=>root.render(React.createElement(Harness)));
 const input=()=>container.querySelector<HTMLInputElement>('input')!;const button=()=>container.querySelector('button')!;const draft=async(value='20')=>act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new dom.window.Event('input',{bubbles:true}));});const submit=async()=>act(async()=>input().closest('form')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
 return{container,render,input,button,draft,submit,bytes:()=>bytes,writes:()=>writes,fault:(v:string)=>{fault=v;},value:()=>JSON.parse(container.querySelector('output')!.textContent!),close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}};
}
for(const mode of['throw','drop','uncertain','mismatch'])test(`${mode} review-cost failure preserves acknowledged cost and draft, never retries or rolls back`,()=>fixture(mode,async f=>{
 await f.render();await f.draft();assert.equal(f.value(),10);assert.equal(f.writes(),0);await f.submit();assert.equal(f.value(),10);assert.equal(f.input().value,'20');assert(f.button().disabled);assert.match(f.container.textContent!,/save could not be verified/);assert.doesNotMatch(f.container.textContent!,/SYN-private|Review cost saved/);const bytes=f.bytes();assert.equal(bytes,mode==='uncertain'?'20':mode==='mismatch'?'30':'10');f.fault('ok');await f.submit();assert.equal(f.writes(),1);assert.equal(f.bytes(),bytes);
}));
for(const raw of['0x10','1e3','0.005','-1','0','NaN','Infinity','R 10','1,000','9007199254740992'])test(`invalid retained cost ${raw} cannot become an editable guessed cost`,()=>fixture('ok',async f=>{
 await f.render();assert.equal(f.value(),null);assert.match(f.container.textContent!,/could not be read/);await f.draft();await f.submit();assert.equal(f.bytes(),raw);assert.equal(f.writes(),0);assert(f.button().disabled);
},raw));
test('denied cost read stays held after browser recovers and redacts exception details',()=>fixture('read',async f=>{
 await f.render();f.fault('ok');await f.draft();await f.submit();assert.equal(f.value(),null);assert.equal(f.writes(),0);assert.equal(f.bytes(),'10');assert.match(f.container.textContent!,/could not be read/);assert.doesNotMatch(f.container.textContent!,/SYN-private/);
}));
test('healthy draft is not persisted or counted until acknowledgment; blank save marks cost unrecorded',()=>fixture('ok',async f=>{
 await f.render();assert.equal(f.input().value,'10');await f.draft();assert.equal(f.value(),10);assert.equal(f.bytes(),'10');await f.submit();assert.equal(f.value(),20);assert.equal(f.bytes(),'20');assert.match(f.container.textContent!,/saved in this browser/);await f.draft('');assert.equal(f.value(),20);await f.submit();assert.equal(f.value(),null);assert.equal(f.bytes(),'');
}));
for(const raw of[null,'',' 10.50 '])test(`supported missing/legacy cost ${JSON.stringify(raw)} is read without rewrite`,()=>fixture('ok',async f=>{
 await f.render();assert.equal(f.value(),raw?.trim()?10.5:null);assert.equal(f.writes(),0);assert.equal(f.bytes(),raw);assert(!f.button().disabled);
},raw));
test('invalid cost drafts write nothing and can be corrected without a storage failure latch',()=>fixture('ok',async f=>{
 await f.render();for(const text of['0','-1','1e3','0x10','0.005','NaN','1,000','R10','90071992547409.91']){await f.draft(text);await f.submit();assert.equal(f.writes(),0);assert.equal(f.value(),10);assert.equal(f.input().value,text);assert.match(f.container.textContent!,/positive amount/);assert(!f.button().disabled);}await f.draft('20.01');await f.submit();assert.equal(f.value(),20.01);assert.equal(f.writes(),1);
}));
test('review-cost parser enforces lexical decimal and exact numeric cent roundtrip without guessing',()=>{
 for(const text of['','  ','01.20','0.01','50000','50000.00'])assert(parseReviewCost(text).ok,text);
 for(const text of['.5','1.','+1','1e2','0.001','0','-0','NaN','Infinity','90071992547409.91','9007199254740992'])assert.equal(parseReviewCost(text).ok,false,text);
});
