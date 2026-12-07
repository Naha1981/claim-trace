import React from 'react';
import{ledgerCents}from'../lib/engine/ledgerMoney';

const KEY='claimtrace-review-cost';
const READ_FAILURE='The local review cost could not be read as a supported amount. Cost editing is blocked; cost-dependent figures are unavailable. Preserve existing browser records and reload/reconcile the original cost before retrying.';
export const COST_SAVE_FAILURE='The local review cost save could not be verified. Stored records may have changed; cost-dependent figures still use the last acknowledged cost. Cost editing is blocked. Keep your draft and reload/reconcile before retrying. No rollback or automatic retry was performed.';
const INVALID_COST='Enter a positive amount in rand with at most two decimal places, within the supported exact range, or leave blank to mark the cost as not recorded. Do not use currency symbols, commas or exponent notation.';
// Existing plain-string key. Empty means not recorded, never zero. This guard
// does not turn a supplied local cost into authenticated Finance evidence.
export function parseReviewCost(text:string):{ok:true;value:number|null}|{ok:false}{
 const trimmed=text.trim();if(trimmed==='')return{ok:true,value:null};
 if(!/^\d+(?:\.\d{1,2})?$/.test(trimmed))return{ok:false};
 const value=Number(trimmed);const cents=ledgerCents(value);
 if(cents===null||cents!==BigInt(trimmed.split('.')[0])*100n+BigInt((trimmed.split('.')[1]??'').padEnd(2,'0')))return{ok:false};
 return{ok:true,value};
}
function read(){
 try{const costText=localStorage.getItem(KEY)??'';const parsed=parseReviewCost(costText);if(!parsed.ok)throw Error('Unreadable review cost');return{costText,reviewCostZar:parsed.value,costError:''};}
 catch{return{costText:'',reviewCostZar:null as number|null,costError:READ_FAILURE};}
}
// Constant-key, mounted-manager acknowledgment only; not durability, CAS,
// a cross-key transaction or trusted report/Finance authorisation.
export function useReviewCostStorage(){
 const[state,setState]=React.useState(read);const blocked=React.useRef(Boolean(state.costError));
 const saveCost=(costText:string):boolean=>{
  if(blocked.current)return false;const parsed=parseReviewCost(costText);if(!parsed.ok)return false;
  try{
   localStorage.setItem(KEY,costText);
   if(localStorage.getItem(KEY)!==costText)throw Error('Cost acknowledgment mismatch');
   setState({costText,reviewCostZar:parsed.value,costError:''});return true;
  }catch{blocked.current=true;setState(previous=>({...previous,costError:COST_SAVE_FAILURE}));return false;}
 };
 return{...state,saveCost};
}
export function ReviewCostForm({costText,onSave,disabled}:{costText:string;onSave:(s:string)=>boolean;disabled:boolean}){
 const[draft,setDraft]=React.useState(costText);const[msg,setMsg]=React.useState('');const[failed,setFailed]=React.useState(false);
 return <form onSubmit={e=>{
  e.preventDefault();if(disabled)return;
  if(!parseReviewCost(draft).ok){setFailed(true);setMsg(INVALID_COST);return;}
  if(!onSave(draft)){setFailed(true);setMsg('Review cost not confirmed. Keep your draft and check the storage warnings; figures were not advanced.');return;}
  setFailed(false);setMsg('Review cost saved in this browser only. This is not verified Finance evidence.');
 }}>
  <label className="mw-field">Review cost in rand (you enter this, it is never estimated)<input data-testid="kpi-cost" inputMode="decimal" value={draft} onChange={e=>{setDraft(e.target.value);setMsg('');}} placeholder="e.g. 50000"/></label>
  <p className="mw-grey">Draft changes do not affect figures until saved. Leave blank and save to mark cost as not recorded.</p>
  <button className="mw-btn" type="submit" disabled={disabled}>Save review cost</button>
  {msg&&<p role="status" className={failed?'mw-bad':'mw-ok'} data-testid="cost-save-msg">{msg}</p>}
 </form>;
}
