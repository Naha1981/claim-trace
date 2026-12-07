import test from 'node:test';
import assert from 'node:assert/strict';
import {INVESTIGATION_PANELS as panels, investigationSurfaceMessage as message, readInvestigationSurface as read, planInvestigationPanels as plan} from './investigationSurface';
const surface='ct-investigation-fixture';
const wire=()=>JSON.parse(message(surface,panels));
test('app-owned catalogue creates A2UI1.0 layout with outbound data model disabled',()=>{const m=wire();assert.equal(m.version,'1.0');assert.equal(m.createSurface.sendDataModel,false);assert.deepEqual(read(JSON.stringify(m),surface),[...panels]);assert(!JSON.stringify(m).includes('SYN-case'));});
for(const [question,expected] of [['why flagged',['overview','explanation']],['compare documents',['overview','comparison']],['entity graph',['overview','relationships']],['recover money',['overview','recovery']],['why, compare documents and recover money',['overview','explanation','comparison','recovery']]] as const)test('local keyword planner: '+question,()=>{assert.deepEqual(plan(question),[...expected]);});
test('unrecognised question returns all panels; no invented answer or action',()=>{assert.deepEqual(plan('hello'),[...panels]);assert.deepEqual(plan(''),[...panels]);assert.deepEqual(plan('reject claim and authorise payment'),['overview','recovery']);});
for(const [name,change]of[
 ['foreign surface',(m:any)=>m.createSurface.surfaceId='ct-investigation-other'],
 ['remote catalogue',(m:any)=>m.createSurface.catalogId='https://untrusted.invalid/catalog'],
 ['outbound model',(m:any)=>m.createSurface.sendDataModel=true],
 ['agent data model',(m:any)=>m.createSurface.dataModel={case_id:'other'}],
 ['raw HTML',(m:any)=>m.createSurface.components[1].html='<script>bad()</script>'],
 ['external URL',(m:any)=>m.createSurface.components[1].url='https://untrusted.invalid'],
 ['command action',(m:any)=>m.createSurface.components[1].action='approve_payment'],
 ['dynamic binding',(m:any)=>m.createSurface.components[1].panel={'@path':'/secret'}],
 ['hidden host safety',(m:any)=>m.createSurface.components[0].accessibility={hidden:true}],
 ['duplicate component',(m:any)=>m.createSurface.components[2]=m.createSurface.components[1]],
 ['cycle',(m:any)=>m.createSurface.components[0].children[0]='root'],
 ['missing overview',(m:any)=>{m.createSurface.components.splice(1,1);m.createSurface.components[0].children.shift();}],
 ['wrong version',(m:any)=>m.version='0.9'],
 ['function envelope',(m:any)=>m.callRendererFunction={name:'fetch'}],
 ['wrong component type',(m:any)=>m.createSurface.components[1].component='WebView'],
 ['unmatched children',(m:any)=>m.createSurface.components[0].children.reverse()],
 ['prototype payload',(m:any)=>Object.defineProperty(m.createSurface,'__proto__',{value:{polluted:true},enumerable:true})],
]as const)test('receiver refuses '+name,()=>{const m=wire();change(m);assert.throws(()=>read(JSON.stringify(m),surface));assert.equal(({} as any).polluted,undefined);});
test('oversized wire is held before JSON parsing and oversized question never becomes model data',()=>{assert.throws(()=>read(' '.repeat(8193),surface),/exceeds policy/);assert.throws(()=>plan('x'.repeat(601)),/600/);assert.throws(()=>read(JSON.stringify(wire()),'bad-surface'));});
test('no silent partial tree on missing components or array root',()=>{assert.throws(()=>read('[]',surface));const m=wire();m.createSurface.components=[];assert.throws(()=>read(JSON.stringify(m),surface));});
