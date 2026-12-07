// SHIP-01 OFFLINE FINANCE DESIGN PROPOSAL. No IO/DB/clock/authority/FX or real
// bank reconciliation. Consistent fictional postings NEVER authorise runtime use.
import{createHash}from'node:crypto';
export const FINANCIAL_CONTRACT_VERSION='synthetic-financial-lifecycle-v1';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const own=(v,k)=>Object.hasOwn(v,k);
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,160}$/.test(v);
const positive=v=>typeof v==='string'&&/^[1-9]\d{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const nonnegative=v=>v==='0'||positive(v);
const currency=v=>typeof v==='string'&&/^[A-Z]{3}$/.test(v);
function canonical(v,depth=0){
 need(depth<40,'INVALID_SERIALIZATION');
 if(v===null||typeof v==='string'||typeof v==='boolean')return v;
 if(typeof v==='number'){need(Number.isSafeInteger(v),'INVALID_SERIALIZATION');return v;}
 need(v&&typeof v==='object'&&Object.getOwnPropertySymbols(v).length===0,'INVALID_SERIALIZATION');
 if(Array.isArray(v)){need(Object.getOwnPropertyNames(v).length===v.length+1,'INVALID_SERIALIZATION');return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));need(d&&own(d,'value')&&d.enumerable,'INVALID_SERIALIZATION');return canonical(d.value,depth+1);});}
 need([Object.prototype,null].includes(Object.getPrototypeOf(v)),'INVALID_SERIALIZATION');
 return Object.fromEntries(Object.getOwnPropertyNames(v).sort().map(k=>{const d=Object.getOwnPropertyDescriptor(v,k);need(d.enumerable&&own(d,'value'),'INVALID_SERIALIZATION');return[k,canonical(d.value,depth+1)];}));
}
const bytes=v=>JSON.stringify(canonical(v));
function fields(v,keys){need(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|'),'INVALID_SHAPE');}
const TYPES=Object.freeze({payment_instruction:['identity_id','source_event_key'],settlement:['identity_id','source_event_key'],declare_loss:['settlement_id'],payment_compensation:['settlement_id','identity_id','source_event_key','correct_minor','loss_reductions'],receipt:['identity_id','source_event_key'],allocate_receipt:['receipt_id','loss_id'],reverse_allocation:['allocation_id'],reconcile:['allocation_id','bank_identity_id','bank_evidence_ref'],reverse_reconciliation:['reconciliation_id'],recognise_recovery:['reconciliation_id'],reverse_recognition:['recognition_id'],receipt_refund:['receipt_id','identity_id','source_event_key']});
const COMMON=['id','kind','insurer_id','claim_id','currency','amount_minor','evidence_ref','command_receipt_ref'];
const DIRECTIONS={settlement:'outgoing',receipt:'incoming',payment_compensation:'incoming',receipt_refund:'outgoing'};
const CODES=new Set(['INVALID_SERIALIZATION','INVALID_SHAPE','SYNTHETIC_ACK_REQUIRED','UNSUPPORTED_VERSION','INVALID_INSURER','INVALID_IDENTITIES','INVALID_IDENTITY','DUPLICATE_IDENTITY','ECONOMIC_IDENTITY_COLLISION','INVALID_EVENTS','UNSUPPORTED_EVENT','INVALID_EVENT','DUPLICATE_EVENT','EVENT_SCOPE','INVALID_AMOUNT','INVALID_REFERENCE','WRONG_EVENT_KIND','REFERENCE_SCOPE','IDENTITY_SCOPE','IDENTITY_UNRESOLVED','SOURCE_EVENT_REPLAY','IDENTITY_PRINCIPAL_EXCEEDED','LOSS_EXCEEDS_NET_SETTLEMENT','INVALID_COMPENSATION_SPLIT','COMPENSATION_EXCEEDS_ORIGINAL','CORRECT_COMPENSATION_EXCEEDS_BALANCE','LOSS_COMPENSATION_EXCEEDS_BALANCE','COMPENSATION_NEEDS_ALLOCATION_CORRECTION','ALLOCATION_EXCEEDS_RECEIPT','ALLOCATION_EXCEEDS_ACTIVE_LOSS','ALLOCATION_REVERSAL_EXCEEDS_ORIGINAL','ALLOCATION_REVERSAL_NEEDS_RECONCILIATION_CORRECTION','BANK_IDENTITY_MISMATCH','RECONCILIATION_EXCEEDS_ALLOCATION','RECONCILIATION_REVERSAL_EXCEEDS_ORIGINAL','RECONCILIATION_REVERSAL_NEEDS_RECOGNITION_CORRECTION','RECOGNITION_EXCEEDS_RECONCILIATION','RECOGNITION_REVERSAL_EXCEEDS_ORIGINAL','REFUND_EXCEEDS_ORIGINAL','REFUND_NEEDS_ALLOCATION_CORRECTION']);

/** Ordered fictional posting replay, not bank/source truth, permission, a
 * canonical migration or a durable/concurrent accounting implementation. */
export function replaySyntheticFinancialLifecycle(input){
 let at=null;
 try{
  const f=JSON.parse(bytes(input));fields(f,['version','synthetic','not_customer_data','not_actual_finance_authority','insurer_id','identities','events']);
  need(f.synthetic===true&&f.not_customer_data===true&&f.not_actual_finance_authority===true,'SYNTHETIC_ACK_REQUIRED');need(f.version===FINANCIAL_CONTRACT_VERSION,'UNSUPPORTED_VERSION');need(id(f.insurer_id),'INVALID_INSURER');
  need(Array.isArray(f.identities),'INVALID_IDENTITIES');const identities=new Map(),identityKeys=new Set(),used=new Map();
  for(const row of f.identities){
   fields(row,['id','insurer_id','kind','namespace','reference','currency','principal_minor','resolution']);
   need(id(row.id)&&row.insurer_id===f.insurer_id&&own(DIRECTIONS,row.kind)&&id(row.namespace)&&id(row.reference)&&currency(row.currency)&&positive(row.principal_minor)&&['resolved','held'].includes(row.resolution),'INVALID_IDENTITY');
   need(!identities.has(row.id),'DUPLICATE_IDENTITY');const key=JSON.stringify([row.namespace,row.reference,DIRECTIONS[row.kind]]);need(!identityKeys.has(key),'ECONOMIC_IDENTITY_COLLISION');identityKeys.add(key);identities.set(row.id,row);used.set(row.id,0n);
  }
  need(Array.isArray(f.events),'INVALID_EVENTS');const events=new Map(),settlements=new Map(),losses=new Map(),receipts=new Map(),allocations=new Map(),reconciliations=new Map(),recognitions=new Map(),sourceKeys=new Set(),groups=new Map();
  const all=map=>[...map.values()];const sum=(map,predicate,key='net')=>all(map).filter(predicate).reduce((n,r)=>n+r[key],0n);
  const ref=(map,key,e,kind)=>{need(id(key)&&events.has(key),'INVALID_REFERENCE');need(map.has(key),'WRONG_EVENT_KIND');const r=map.get(key);need(r.event.claim_id===e.claim_id&&r.event.currency===e.currency,'REFERENCE_SCOPE');if(kind)need(r.event.kind===kind,'WRONG_EVENT_KIND');return r;};
  const consume=(e,kind,amount,posting=true)=>{
   need(id(e.identity_id)&&identities.has(e.identity_id),'INVALID_REFERENCE');const tx=identities.get(e.identity_id);need(tx.kind===kind&&tx.currency===e.currency,'IDENTITY_SCOPE');need(tx.resolution==='resolved','IDENTITY_UNRESOLVED');
   need(id(e.source_event_key)&&!sourceKeys.has(e.source_event_key),'SOURCE_EVENT_REPLAY');sourceKeys.add(e.source_event_key);
   if(posting){const next=used.get(tx.id)+amount;need(next<=BigInt(tx.principal_minor),'IDENTITY_PRINCIPAL_EXCEEDED');used.set(tx.id,next);}return tx;
  };
  const allocatedToLoss=key=>sum(allocations,a=>a.event.loss_id===key);
  const allocatedFromReceipt=key=>sum(allocations,a=>a.event.receipt_id===key);
  const reconciledFromAllocation=key=>sum(reconciliations,r=>r.event.allocation_id===key);
  const recognisedFromReconciliation=key=>sum(recognitions,r=>r.event.reconciliation_id===key);
  for(const e of f.events){
   need(e&&own(TYPES,e.kind),'UNSUPPORTED_EVENT');fields(e,[...COMMON,...TYPES[e.kind]]);need(id(e.id)&&id(e.claim_id)&&currency(e.currency)&&id(e.evidence_ref)&&id(e.command_receipt_ref),'INVALID_EVENT');at=e.id;need(e.insurer_id===f.insurer_id,'EVENT_SCOPE');need(!events.has(e.id),'DUPLICATE_EVENT');need(positive(e.amount_minor),'INVALID_AMOUNT');const amount=BigInt(e.amount_minor);
   const groupKey=JSON.stringify([e.claim_id,e.currency]);if(!groups.has(groupKey))groups.set(groupKey,{claim_id:e.claim_id,currency:e.currency});
   if(e.kind==='payment_instruction')consume(e,'settlement',amount,false);
   if(e.kind==='settlement'){consume(e,'settlement',amount);settlements.set(e.id,{event:e,gross:amount,net:amount});}
   if(e.kind==='declare_loss'){
    const original=ref(settlements,e.settlement_id,e,'settlement');need(sum(losses,l=>l.event.settlement_id===e.settlement_id)+amount<=original.net,'LOSS_EXCEEDS_NET_SETTLEMENT');losses.set(e.id,{event:e,gross:amount,net:amount});
   }
   if(e.kind==='payment_compensation'){
    const original=ref(settlements,e.settlement_id,e,'settlement');consume(e,'payment_compensation',amount);need(amount<=original.net,'COMPENSATION_EXCEEDS_ORIGINAL');need(nonnegative(e.correct_minor)&&Array.isArray(e.loss_reductions),'INVALID_COMPENSATION_SPLIT');
    const reductions=new Set();let reduced=0n;const correct=BigInt(e.correct_minor),activeLoss=sum(losses,l=>l.event.settlement_id===e.settlement_id);
    need(correct<=original.net-activeLoss,'CORRECT_COMPENSATION_EXCEEDS_BALANCE');
    for(const r of e.loss_reductions){fields(r,['loss_id','amount_minor']);need(id(r.loss_id)&&positive(r.amount_minor)&&!reductions.has(r.loss_id),'INVALID_COMPENSATION_SPLIT');reductions.add(r.loss_id);const loss=ref(losses,r.loss_id,e,'declare_loss');need(loss.event.settlement_id===e.settlement_id,'REFERENCE_SCOPE');const n=BigInt(r.amount_minor);need(n<=loss.net,'LOSS_COMPENSATION_EXCEEDS_BALANCE');need(allocatedToLoss(r.loss_id)<=loss.net-n,'COMPENSATION_NEEDS_ALLOCATION_CORRECTION');loss.net-=n;reduced+=n;}
    need(correct+reduced===amount,'INVALID_COMPENSATION_SPLIT');original.net-=amount;
   }
   if(e.kind==='receipt'){consume(e,'receipt',amount);receipts.set(e.id,{event:e,gross:amount,net:amount});}
   if(e.kind==='allocate_receipt'){
    const receipt=ref(receipts,e.receipt_id,e,'receipt'),loss=ref(losses,e.loss_id,e,'declare_loss');need(allocatedFromReceipt(e.receipt_id)+amount<=receipt.net,'ALLOCATION_EXCEEDS_RECEIPT');need(allocatedToLoss(e.loss_id)+amount<=loss.net,'ALLOCATION_EXCEEDS_ACTIVE_LOSS');allocations.set(e.id,{event:e,gross:amount,net:amount});
   }
   if(e.kind==='reverse_allocation'){
    const original=ref(allocations,e.allocation_id,e,'allocate_receipt');need(amount<=original.net,'ALLOCATION_REVERSAL_EXCEEDS_ORIGINAL');need(reconciledFromAllocation(e.allocation_id)<=original.net-amount,'ALLOCATION_REVERSAL_NEEDS_RECONCILIATION_CORRECTION');original.net-=amount;
   }
   if(e.kind==='reconcile'){
    const allocation=ref(allocations,e.allocation_id,e,'allocate_receipt'),receipt=receipts.get(allocation.event.receipt_id);need(id(e.bank_evidence_ref)&&e.bank_identity_id===receipt.event.identity_id,'BANK_IDENTITY_MISMATCH');need(reconciledFromAllocation(e.allocation_id)+amount<=allocation.net,'RECONCILIATION_EXCEEDS_ALLOCATION');reconciliations.set(e.id,{event:e,gross:amount,net:amount});
   }
   if(e.kind==='reverse_reconciliation'){
    const original=ref(reconciliations,e.reconciliation_id,e,'reconcile');need(amount<=original.net,'RECONCILIATION_REVERSAL_EXCEEDS_ORIGINAL');need(recognisedFromReconciliation(e.reconciliation_id)<=original.net-amount,'RECONCILIATION_REVERSAL_NEEDS_RECOGNITION_CORRECTION');original.net-=amount;
   }
   if(e.kind==='recognise_recovery'){
    const rec=ref(reconciliations,e.reconciliation_id,e,'reconcile');need(recognisedFromReconciliation(e.reconciliation_id)+amount<=rec.net,'RECOGNITION_EXCEEDS_RECONCILIATION');recognitions.set(e.id,{event:e,gross:amount,net:amount});
   }
   if(e.kind==='reverse_recognition'){const original=ref(recognitions,e.recognition_id,e,'recognise_recovery');need(amount<=original.net,'RECOGNITION_REVERSAL_EXCEEDS_ORIGINAL');original.net-=amount;}
   if(e.kind==='receipt_refund'){
    const original=ref(receipts,e.receipt_id,e,'receipt');consume(e,'receipt_refund',amount);need(amount<=original.net,'REFUND_EXCEEDS_ORIGINAL');need(allocatedFromReceipt(e.receipt_id)<=original.net-amount,'REFUND_NEEDS_ALLOCATION_CORRECTION');original.net-=amount;
   }
   events.set(e.id,e);
  }
  const balances=all(groups).map(group=>{
   const matches=r=>r.event.claim_id===group.claim_id&&r.event.currency===group.currency;
   const grossSettled=sum(settlements,matches,'gross'),netSettled=sum(settlements,matches),grossLoss=sum(losses,matches,'gross'),activeLoss=sum(losses,matches),netReceipts=sum(receipts,matches),allocated=sum(allocations,matches),cleared=sum(reconciliations,matches),recognised=sum(recognitions,matches);
   return{...group,gross_settled_minor:String(grossSettled),compensated_payment_minor:String(grossSettled-netSettled),net_settled_minor:String(netSettled),gross_incorrect_minor:String(grossLoss),compensated_incorrect_minor:String(grossLoss-activeLoss),active_incorrect_minor:String(activeLoss),net_receipts_minor:String(netReceipts),unapplied_receipts_minor:String(netReceipts-allocated),allocated_receipts_minor:String(allocated),bank_reconciled_minor:String(cleared),recognised_recovery_minor:String(recognised),remaining_unallocated_loss_minor:String(activeLoss-allocated),outstanding_after_cleared_receipts_minor:String(activeLoss-cleared)};
  }).sort((a,b)=>a.claim_id.localeCompare(b.claim_id)||a.currency.localeCompare(b.currency));
  return{status:'PROPOSAL_SCENARIO_CONSISTENT',runtime_authorised:false,reason:null,at_event_id:null,balances,posting_snapshot_sha256:createHash('sha256').update(bytes(f)).digest('hex')};
 }catch(error){return{status:'HELD',runtime_authorised:false,reason:error instanceof Error&&CODES.has(error.message)?error.message:'MALFORMED_PROPOSAL',at_event_id:at,balances:null,posting_snapshot_sha256:null};}
}
