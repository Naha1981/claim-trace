import React from 'react';

export type Handoff={claim_ref:string;note:string;at:string};
const KEY='claimtrace-manager-handoffs';
const READ_FAILURE='Local handoff records could not be read. Handoff recording is blocked and the displayed history may be incomplete. Preserve existing browser records and reload/reconcile the original source; do not replace unreadable history with an empty list.';
export const HANDOFF_SAVE_FAILURE='The local handoff save could not be verified. Stored records may have changed; the displayed history was not advanced. Handoff recording is blocked. Keep your note and reload/reconcile before retrying. No rollback or automatic retry was performed; no colleague was notified.';
function readable(value:unknown):value is Handoff[]{
 return Array.isArray(value)&&value.every(h=>h&&typeof h==='object'&&!Array.isArray(h)&&['claim_ref','note','at'].every(k=>typeof h[k]==='string'));
}
function read(){
 try{const raw=localStorage.getItem(KEY);const handoffs:unknown=raw===null?[]:JSON.parse(raw);if(!readable(handoffs))throw Error('Unreadable handoff envelope');return{handoffs,handoffError:''};}
 catch{return{handoffs:[] as Handoff[],handoffError:READ_FAILURE};}
}
// Existing constant-key local history only. Not delivery, recipient assignment,
// authentication, durable workflow, cross-tab CAS or an immutable audit trail.
export function useManagerHandoffStorage(){
 const[state,setState]=React.useState(read);const blocked=React.useRef(Boolean(state.handoffError));
 const saveHandoffs=(handoffs:Handoff[]):boolean=>{
  if(blocked.current)return false;
  try{
   if(!readable(handoffs))throw Error('Unreadable handoff intent');
   const serialized=JSON.stringify(handoffs);localStorage.setItem(KEY,serialized);
   if(localStorage.getItem(KEY)!==serialized)throw Error('Handoff acknowledgment mismatch');
   setState({handoffs,handoffError:''});return true;
  }catch{blocked.current=true;setState(previous=>({...previous,handoffError:HANDOFF_SAVE_FAILURE}));return false;}
 };
 return{...state,saveHandoffs};
}

// Caller keys this form by exact selected claim reference so note/confirmation
// do not become instructions for a different claim when the queue advances.
export function ManagerHandoffForm({claimRef,onSave,disabled}:{claimRef:string;onSave:(h:Handoff)=>boolean;disabled:boolean}){
 const[confirm,setConfirm]=React.useState(false);const[note,setNote]=React.useState('');const[msg,setMsg]=React.useState('');const[failed,setFailed]=React.useState(false);
 return <div className="mw-handoff"><h3>Hand off for review</h3>
  <p className="mw-grey">Local record only. No colleague is assigned or notified, and nothing is sent outside this browser.</p>
  <label className="mw-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I checked this claim and want a colleague to review it.</label>
  <input aria-label="Note for the colleague" value={note} onChange={e=>setNote(e.target.value)} placeholder="Short note (optional)"/>
  <button className="mw-btn" disabled={disabled||!confirm} onClick={()=>{
   if(disabled||!confirm)return;
   if(!onSave({claim_ref:claimRef,note:note.trim(),at:new Date().toISOString()})){setFailed(true);setMsg('Local handoff record not confirmed. Keep your note and check the storage warnings; no colleague was notified.');return;}
   setFailed(false);setConfirm(false);setNote('');setMsg('Local handoff record saved in this browser only. No colleague was notified.');
  }}>Hand off</button>
  {msg&&<p role="status" className={failed?'mw-bad':'mw-ok'} data-testid="handoff-msg">{msg}</p>}
 </div>;
}
