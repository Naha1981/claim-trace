import test from 'node:test';import assert from 'node:assert/strict';import React,{act}from'react';import{JSDOM}from'jsdom';
import{ManagerHandoffForm,useManagerHandoffStorage}from'./ManagerHandoff';
const key='claimtrace-manager-handoffs';const original=[{claim_ref:'SYN-OLD',note:'SYN original note',at:'2026-11-01T00:00:00Z'}];
async function fixture(mode:string,run:(f:Awaited<ReturnType<typeof setup>>)=>Promise<void>,raw:string|null=JSON.stringify(original)){const f=await setup(mode,raw);try{await run(f);}finally{await f.close();}}
async function setup(mode:string,raw:string|null){
 const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'https://example.test'});const saved=new Map<string,PropertyDescriptor|undefined>();let bytes=raw,fault=mode,writes=0;
 const local={getItem:(k:string)=>{assert.equal(k,key);if(fault==='read')throw Error('SYN-private-read');return bytes;},setItem:(k:string,v:string)=>{assert.equal(k,key);writes++;if(fault==='throw')throw Error('SYN-private-write');if(fault==='drop')return;bytes=v;if(fault==='uncertain')fault='read';if(fault==='mismatch')bytes='[]';}};
 for(const[k,v]of Object.entries({window:dom.window,document:dom.window.document,navigator:dom.window.navigator,localStorage:local,IS_REACT_ACT_ENVIRONMENT:true})){saved.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});}
 const container=dom.window.document.getElementById('root')!;const{createRoot}=await import('react-dom/client');const root=createRoot(container);
 function Harness({refName}:{refName:string}){const{handoffs,handoffError,saveHandoffs}=useManagerHandoffStorage();return React.createElement(React.Fragment,null,React.createElement('p',{'data-testid':'error'},handoffError),React.createElement('output',null,JSON.stringify(handoffs)),React.createElement(ManagerHandoffForm,{key:refName,claimRef:refName,disabled:Boolean(handoffError),onSave:h=>saveHandoffs([...handoffs,h])}));}
 const render=async(refName='SYN-A')=>act(async()=>root.render(React.createElement(Harness,{refName})));
 const note=()=>container.querySelector<HTMLInputElement>('[aria-label="Note for the colleague"]')!;const button=()=>container.querySelector('button')!;const confirm=()=>container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
 const draft=async()=>{await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(note(),'SYN note for A only');note().dispatchEvent(new dom.window.Event('input',{bubbles:true}));confirm().click();});};
 const click=async()=>act(async()=>button().click());
 return{container,render,note,button,confirm,draft,click,bytes:()=>bytes,writes:()=>writes,fault:(v:string)=>{fault=v;},close:async()=>{await act(async()=>root.unmount());dom.window.close();for(const[k,d]of saved){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}}};
}
for(const mode of['throw','drop','uncertain','mismatch'])test(`${mode} handoff failure keeps acknowledged history and note without rollback or retry`,()=>fixture(mode,async f=>{
 await f.render();await f.draft();await f.click();assert.equal(f.note().value,'SYN note for A only');assert(f.confirm().checked);assert(f.button().disabled);assert.deepEqual(JSON.parse(f.container.querySelector('output')!.textContent!),original);assert.match(f.container.textContent!,/save could not be verified/);assert.doesNotMatch(f.container.textContent!,/SYN-private|Local handoff record saved/);const bytes=f.bytes();if(mode==='throw'||mode==='drop')assert.equal(bytes,JSON.stringify(original));if(mode==='uncertain')assert.equal(JSON.parse(bytes!).length,2);if(mode==='mismatch')assert.equal(bytes,'[]');f.fault('ok');await f.click();assert.equal(f.writes(),1);assert.equal(f.bytes(),bytes);
}));
for(const raw of['{bad-json','null','{}','[null]','[["SYN-A"]]','[{"claim_ref":"SYN-A","note":7,"at":"SYN"}]','[{"claim_ref":"SYN-A","note":"SYN"}]'])test(`unreadable handoff history ${raw} cannot be overwritten as empty`,()=>fixture('ok',async f=>{
 await f.render();await f.draft();await f.click();assert(f.button().disabled);assert.equal(f.bytes(),raw);assert.equal(f.writes(),0);assert.match(f.container.textContent!,/could not be read/);
},raw));
test('denied handoff read holds recording without exposing private exception text',()=>fixture('read',async f=>{
 await f.render();f.fault('ok');await f.draft();await f.click();assert.equal(f.writes(),0);assert.equal(f.bytes(),JSON.stringify(original));assert.match(f.container.textContent!,/could not be read/);assert.doesNotMatch(f.container.textContent!,/SYN-private/);
}));
for(const raw of[null,JSON.stringify(original)])test(`healthy handoff acknowledgment preserves retained history and clears only the saved draft (${raw===null?'missing':'retained'})`,()=>fixture('ok',async f=>{
 await f.render();assert.equal(f.writes(),0);await f.draft();await f.click();const all=JSON.parse(f.bytes()!);assert.equal(all.length,raw===null?1:2);if(raw!==null)assert.deepEqual(all[0],original[0]);assert.equal(all.at(-1).claim_ref,'SYN-A');assert.equal(all.at(-1).note,'SYN note for A only');assert.equal(f.note().value,'');assert(!f.confirm().checked);assert.match(f.container.textContent!,/Local handoff record saved/);assert.match(f.container.textContent!,/No colleague was notified/);
},raw));
test('claim-keyed form cannot carry previous claim note or confirmation into another claim',()=>fixture('ok',async f=>{
 await f.render();await f.draft();await f.render('SYN-B');assert.equal(f.note().value,'');assert(!f.confirm().checked);assert(f.button().disabled);assert.equal(f.writes(),0);
}));
