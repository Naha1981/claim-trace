import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Pool} from 'pg';
import {createHash} from 'node:crypto';
import {durableMirrorStartupError} from './durableStartupDiagnostics';
import {restoreDurableFiles,resetDurableMirrorForTest,durableStatus,flushDurableFiles} from './durableMirror';
const secret='SYN_PRIVATE_PASSWORD_HOST_SQL_PATH';
const good=()=>{const content=Buffer.from('SYNTHETIC');return {path:'default/identity.json',content,sha256:createHash('sha256').update(content).digest('hex')};};
function check(error:unknown,step:string){const safe=durableMirrorStartupError(error);assert.equal(safe.message,`POSTGRES_STARTUP_FAILED: configured mirror step=${step}; local fallback refused`);assert.equal(safe.cause,undefined);assert(!String(safe.stack).includes(secret));return true;}
async function fixture(run:(root:string)=>Promise<void>){const root=fs.mkdtempSync(path.join(os.tmpdir(),'mirror-stage-'));resetDurableMirrorForTest();try{await run(root);}finally{resetDurableMirrorForTest();fs.rmSync(root,{recursive:true,force:true});}}
function environment(value:string){const prior=process.env.CLAIMTRACE_DURABLE_DB_URL;process.env.CLAIMTRACE_DURABLE_DB_URL=value;return()=>{if(prior===undefined)delete process.env.CLAIMTRACE_DURABLE_DB_URL;else process.env.CLAIMTRACE_DURABLE_DB_URL=prior;};}

test('invalid URL is config stage, no connection or local overwrite',t=>fixture(async root=>{
  const restore=environment(`postgresql://u:${secret}@db.example.invalid/data?sslmode=require`);let connects=0;t.mock.method(Pool.prototype,'connect',async()=>{connects++;throw Error(secret);});
  fs.writeFileSync(path.join(root,'identity.json'),'KEEP');
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'config'));assert.equal(connects,0);assert.equal(fs.readFileSync(path.join(root,'identity.json'),'utf8'),'KEEP');}finally{restore();}
}));
for(const [code,expected] of [['ECONNREFUSED','connect'],['ENOTFOUND','connect'],['28P01','connect'],['CERT_HAS_EXPIRED','tls'],['ERR_TLS_CERT_ALTNAME_INVALID','tls'],['SELF_SIGNED_CERT_IN_CHAIN','tls'],['UNABLE_TO_VERIFY_LEAF_SIGNATURE','tls']])test(`connection acquisition classifies ${code} without driver disclosure`,t=>fixture(async root=>{
  const restore=environment(`postgresql://u:${secret}@db.example.invalid/data`);let closes=0;
  t.mock.method(Pool.prototype,'connect',async()=>{throw Object.assign(Error(secret),{code,detail:secret,cause:Error(secret)});});t.mock.method(Pool.prototype,'end',async()=>{closes++;});
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,expected));assert.equal(closes,1);assert.equal(durableStatus().connected,false);assert.equal(await flushDurableFiles(root),0);}finally{restore();}
}));
test('server refusing PostgreSQL SSL negotiation is tls stage',t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');t.mock.method(Pool.prototype,'connect',async()=>{throw Error('The server does not support SSL connections');});t.mock.method(Pool.prototype,'end',async()=>{});
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'tls'));}finally{restore();}
}));
for(const select of [false,true])test(`failure of ${select?'SELECT':'CREATE'} after acquired connection is query stage with released lease and closed pool`,t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');let released=0,closed=0,queries=0;
  t.mock.method(Pool.prototype,'connect',async()=>({query:async()=>{if(!select||++queries===2)throw Object.assign(Error(secret),{code:'42501'});return {rows:[]};},release:()=>{released++;}} as any));
  t.mock.method(Pool.prototype,'end',async()=>{closed++;});
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'query'));assert.equal(released,1);assert.equal(closed,1);assert.equal(durableStatus().files_synced,0);assert.equal(durableStatus().connected,false);}finally{restore();}
}));
test('digest mismatch is restore_integrity, before any local file replaced',()=>fixture(async root=>{
  fs.writeFileSync(path.join(root,'identity.json'),'KEEP');const row=good();row.sha256='0'.repeat(64);
  await assert.rejects(restoreDurableFiles({query:async sql=>({rows:sql.startsWith('SELECT')?[row]:[]})},root),e=>check(e,'restore_integrity'));
  assert.equal(fs.readFileSync(path.join(root,'identity.json'),'utf8'),'KEEP');assert.equal(durableStatus().connected,false);
}));
test('unsafe mirrored path is restore_integrity, not a leaked path',()=>fixture(async root=>{
  await assert.rejects(restoreDurableFiles({query:async sql=>({rows:sql.startsWith('SELECT')?[{...good(),path:`default/../${secret}`}]:[]})},root),e=>check(e,'restore_integrity'));
}));
test('local replace failure is restore_io, not remote snapshot corruption',t=>fixture(async root=>{
  fs.writeFileSync(path.join(root,'identity.json'),'KEEP');const rename=t.mock.method(fs,'renameSync',()=>{throw Object.assign(Error(secret),{code:'EACCES',path:secret});});
  try{await assert.rejects(restoreDurableFiles({query:async sql=>({rows:sql.startsWith('SELECT')?[good()]:[]})},root),e=>check(e,'restore_io'));assert.equal(fs.readFileSync(path.join(root,'identity.json'),'utf8'),'KEEP');assert.equal(durableStatus().connected,false);}finally{rename.mock.restore();}
}));
test('healthy owned pool uses one acquired lease for both startup queries then publishes the pool for mirror flush',t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');let connects=0,released=0,closes=0;const statements:string[]=[];
  t.mock.method(Pool.prototype,'connect',async()=>{connects++;return {query:async(sql:string)=>{statements.push(sql);return {rows:sql.startsWith('SELECT')?[good()]:[]};},release:()=>{released++;}} as any;});
  t.mock.method(Pool.prototype,'end',async()=>{closes++;});
  try{assert.equal(await restoreDurableFiles(undefined,root),1);assert.equal(connects,1);assert.equal(released,1);assert.equal(closes,0);assert.equal(statements.length,2);assert.equal(durableStatus().connected,true);assert.equal(await flushDurableFiles(root),0);}finally{restore();}
}));
test('unbranded, forged or hostile exceptions are unknown and are never inspected by the public formatter',()=>{
  for(const value of [null,undefined,secret,{step:secret,code:'CERT_HAS_EXPIRED',message:secret},Object.defineProperty({},'message',{get(){throw Error(secret);}}),new Proxy({},{get(){throw Error(secret);},getOwnPropertyDescriptor(){throw Error(secret);}})])check(value,'unknown');
});
test('real startup catch uses the fixed formatter rather than the caught error or its cause',()=>{
  const source=fs.readFileSync('server.ts','utf8');assert(source.includes('catch (error) { throw durableMirrorStartupError(error); }'));
});

test('invalid explicit CA is config stage before a connection, without reading a CA path or logging PEM',t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');const previous=process.env.CLAIMTRACE_DURABLE_DB_CA_PEM;process.env.CLAIMTRACE_DURABLE_DB_CA_PEM=`-----BEGIN CERTIFICATE-----\n${secret}\n-----END CERTIFICATE-----`;let connects=0;
  t.mock.method(Pool.prototype,'connect',async()=>{connects++;throw Error(secret);});
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'config'));assert.equal(connects,0);}finally{restore();if(previous===undefined)delete process.env.CLAIMTRACE_DURABLE_DB_CA_PEM;else process.env.CLAIMTRACE_DURABLE_DB_CA_PEM=previous;}
}));
test('non-Error and hostile connect failures stay redacted at connect without executing getters',t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');let getters=0;
  t.mock.method(Pool.prototype,'end',async()=>{});
  const errors=[secret,Object.defineProperties({},{code:{get(){getters++;throw Error(secret);}},message:{get(){getters++;throw Error(secret);}}}),new Proxy({},{getOwnPropertyDescriptor(){throw Error(secret);}})];
  const connect=t.mock.method(Pool.prototype,'connect',async()=>{throw errors.shift();});
  try{for(let i=0;i<3;i++)await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'connect'));assert.equal(getters,0);}finally{connect.mock.restore();restore();}
}));
test('preflight filesystem access failure is restore_io, not invented digest corruption',t=>fixture(async root=>{
  const stat=t.mock.method(fs,'lstatSync',()=>{throw Object.assign(Error(secret),{code:'EACCES',path:secret});});
  try{await assert.rejects(restoreDurableFiles({query:async()=>({rows:[]})},root),e=>check(e,'restore_io'));}finally{stat.mock.restore();}
}));
test('failed release/end cleanup cannot replace a primary query stage with a raw cleanup exception',t=>fixture(async root=>{
  const restore=environment('postgresql://u:p@db.example.invalid/data');
  t.mock.method(Pool.prototype,'connect',async()=>({query:async()=>{throw Error(secret);},release:()=>{throw Error(secret);}} as any));t.mock.method(Pool.prototype,'end',async()=>{throw Error(secret);});
  try{await assert.rejects(restoreDurableFiles(undefined,root),e=>check(e,'query'));assert.equal(durableStatus().connected,false);}finally{restore();}
}));

test('documented complete mirror URL accepts either scheme, optional port/verify-full and encoded credential characters without a core URL or custom CA',async()=>{
  const {verifiedPostgresConfig}=await import('./postgresTransport');
  for(const scheme of ['postgres','postgresql'])for(const suffix of ['','?sslmode=verify-full']){
    const config=verifiedPostgresConfig(`${scheme}://mirror%40user:p%40ss%3A%2F%3F%23%25@db.example.invalid/mirror_db${suffix}`);
    assert.equal(config.host,'db.example.invalid');assert.equal(config.port,5432);assert.equal(config.user,'mirror@user');assert.equal(config.password,'p@ss:/?#%');assert.equal(config.database,'mirror_db');
    assert.equal((config.ssl as any).rejectUnauthorized,true);assert.equal((config.ssl as any).ca,undefined);assert.equal(config.connectionString,undefined);
  }
});
