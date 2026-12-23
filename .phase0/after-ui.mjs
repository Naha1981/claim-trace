const B='http://127.0.0.1:3200',H={'content-type':'application/json',origin:B};
const t=(await (await fetch(B+'/api/v1/auth/login',{method:'POST',headers:H,body:JSON.stringify({email:'handler.a1@walk.test',password:'Walkthrough#2026h'})})).json()).access_token;
const s=await (await fetch(B+'/api/state',{headers:{...H,authorization:'Bearer '+t}})).json();
const e=s.evidence_items.at(-1); console.log(JSON.stringify({evidence_id:e.evidence_id,case_ref:e.case_ref,evidence_tag:e.evidence_tag,title:e.title,chain_hash:e.chain_hash.slice(0,16)+'…',claim_exists:s.claims_preview.some(c=>c.claim_id===e.case_ref)}));
