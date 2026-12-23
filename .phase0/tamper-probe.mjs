// Phase 0 temporary probe: who can call /api/vault/simulate-tamper and /restore (local :3200, synthetic only).
const B='http://127.0.0.1:3200',H={'content-type':'application/json',origin:B};
const out=[];
for (const [email,pw] of [['agent@sample.claimtrace.test','Sample#2026'],['finance@sample.claimtrace.test','Sample#2026'],['executive@sample.claimtrace.test','Sample#2026'],['policyholder@sample.claimtrace.test','Sample#2026']]) {
  const lr=await fetch(B+'/api/auth/login',{method:'POST',headers:H,body:JSON.stringify({email,password:pw})});
  const lj=await lr.json().catch(()=>({}));
  if(!(lj.access_token||lj.token)){out.push({email,login:lr.status,err:lj.error});continue;}
  const A={...H,authorization:'Bearer '+(lj.access_token||lj.token)};
  const t=await fetch(B+'/api/vault/simulate-tamper',{method:'POST',headers:{...A,'idempotency-key':'p0-t-'+Date.now()+email},body:'{}'});
  const tj=await t.json().catch(()=>({}));
  const r=await fetch(B+'/api/vault/restore',{method:'POST',headers:{...A,'idempotency-key':'p0-r-'+Date.now()+email},body:'{}'});
  const rj=await r.json().catch(()=>({}));
  out.push({email,role:lj.user?.role,org:lj.user?.org_id,tamper:t.status,tamper_valid_after:tj.verification?.valid,tamper_err:tj.error,restore:r.status,restore_valid_after:rj.verification?.valid});
}
console.log(JSON.stringify(out,null,1));
