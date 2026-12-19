import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {buildAiCallInventory,scanAiCalls} from '../../scripts/ai-call-inventory.mjs';
const published=():ReturnType<typeof buildAiCallInventory>=>JSON.parse(fs.readFileSync('docs/delivery/ai-call-inventory.json','utf8'));

test('AI call inventory is reproducible against current owned sources; no SDK/privacy/offline completion implied',()=>{
 const actual=buildAiCallInventory();assert.deepEqual(actual,published());
 for(const flag of ['sdk_replacement_complete','personal_data_local_only_proven','sdk_human_approval_integrated','offline_field_capture_complete'] as const)assert.equal(actual[flag],false,flag);
 assert.equal(actual.provider_calls_executed_by_inventory,0);
 for(const[file,hash]of Object.entries(actual.source_sha256))assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,file);
});
test('six former product cloud text transports replaced by one SDK local draft transport; specialised paths remain explicit',()=>{
 const p=published();assert.equal(p.counts.text_generation_transport,undefined);assert.equal(p.counts.provider_metadata_probe,undefined);assert.equal(p.counts.local_sdk_text_transport,1);
 assert.deepEqual(p.calls.filter(c=>c.kind==='local_sdk_text_transport').map(c=>c.file),['server/localIntelligence.ts']);
 for(const kind of ['local_media_inference','local_text_embedding','local_ocr_inference','local_speech_inference','browser_speech_output','developer_agent_model'])assert.equal(p.counts[kind],1,kind);
 for(const c of p.calls)assert(fs.readFileSync(c.file,'utf8').split('\n')[c.line-1].includes(c.anchor),c.file+':'+c.line);
 const old=JSON.parse(fs.readFileSync('docs/delivery/sdk-history/pre-wiring-ai-call-inventory.json','utf8'));assert.equal(old.counts.text_generation_transport,6);
});
test('AST finds multiline model generation without treating comments, string examples or deterministic functions as calls',()=>{
 const calls=scanAiCalls({'src/sample.ts':`// ai.models.generateContent({})\nconst example='ai.models.generateContent({})';\nconst x=await ai.models\n.generateContent({contents:question});\ncalculateMoney(1);`});
 assert.equal(calls.length,1);assert.equal(calls[0].line,3);assert.equal(calls[0].kind,'text_generation_transport');
});
test('AST separately counts the two-destination fallback loop and operator endpoint rather than inventing extra HTTP calls',()=>{
 const calls=scanAiCalls({'server/freeModelChain.ts':'await fetcher(option.url, {});','server/modelPolicy.ts':'await fetcher(url.toString(), {});'});
 assert.equal(calls.length,2);assert(calls[0].target.includes('two provider configurations'));assert(calls[1].target.includes('can be remote'));
});
test('local OCR/media/voice and browser speech output do not get labelled as cloud text generation',()=>{
 const calls=scanAiCalls({'server/documentClaimsParse.ts':'await worker.recognize(bytes);','server/mediaCheck.ts':'await session.run(feeds);','src/lib/voice/voskTranscriber.ts':'recognizer.acceptWaveform(audio);','src/components/VoiceCommandPanel.tsx':'window.speechSynthesis.speak(utterance);'});
 assert.equal(calls.length,4);assert(!calls.some(c=>c.kind==='text_generation_transport'));
});
test('offline inventory distinguishes existing self-removing workers and remote jobs from a shipped durable field outbox',()=>{
 for(const file of ['public/sw.js','public/service-worker.js']){const s=fs.readFileSync(file,'utf8');assert(s.includes('registration.unregister()'));assert(!s.includes("addEventListener('fetch'"));}
 const plan=fs.readFileSync('docs/delivery/NAHALABS-OFFLINE-AI-MIGRATION.md','utf8');
 for(const term of ['SDK_SOURCE_REQUIRED','unknown → local-only','idempotency','ambiguous','personal','medical','licence','human approval','audit'])assert(plan.includes(term),term);
});

test('owned adapter transport shape is inventoried separately from legacy cloud regression shapes',()=>{
 const calls=scanAiCalls({'server/localIntelligence.ts':'await this.fetcher(this.config.url, {});'});
 assert.equal(calls.length,1);assert.equal(calls[0].kind,'local_sdk_text_transport');
});
