import React from 'react';
import type {LedgerEvent} from '../lib/engine/claimLedger';

const readFailure='The local ledger could not be read. Figures may be incomplete and ledger editing is blocked. Preserve existing browser records and reload/reconcile the original source before trying again.';
export const LEDGER_SAVE_FAILURE='The local ledger save could not be verified. Stored records may have changed; the displayed ledger was not advanced. Ledger editing is blocked. Keep your draft and reload/reconcile before retrying; do not clear records or guess a replacement.';

// Shape guard only: unknown stages/invalid money/legacy missing transaction refs
// still go to replay for their existing review holds. This is not authentication.
function readable(value:unknown):value is LedgerEvent[]{
 return Array.isArray(value)&&value.every(e=>e&&typeof e==='object'&&!Array.isArray(e)
  &&['id','claim_ref','type','evidence','recorded_by','at'].every(k=>typeof e[k]==='string')
  &&typeof e.amount_zar==='number'&&(e.transaction_ref===undefined||typeof e.transaction_ref==='string'));
}
function read(key:string):{events:LedgerEvent[];storageError:string}{
 try{const raw=localStorage.getItem(key);const events:unknown=raw===null?[]:JSON.parse(raw);if(!readable(events))throw Error('Unreadable ledger envelope');return{events,storageError:''};}
 catch{return{events:[],storageError:readFailure};}
}

/** Stable-key, component-local write acknowledgment. Not durable storage,
 * cross-tab CAS, approval, a multi-key transaction or trusted financial state.
 * Callers must remount when key changes (scan) or use a constant key (manager). */
export function useReviewLedgerStorage(key:string){
 const[state,setState]=React.useState(()=>read(key));
 const blocked=React.useRef(Boolean(state.storageError));
 const saveEvents=(events:LedgerEvent[]):boolean=>{
  if(blocked.current)return false;
  try{
   const serialized=JSON.stringify(events);
   localStorage.setItem(key,serialized);
   if(localStorage.getItem(key)!==serialized)throw Error('Ledger write acknowledgment mismatch');
   setState({events,storageError:''});return true;
  }catch{
   // A setter may have changed storage before readback failed. Never roll back,
   // guess success, retry automatically or change the acknowledged in-memory book.
   blocked.current=true;setState(previous=>({...previous,storageError:LEDGER_SAVE_FAILURE}));return false;
  }
 };
 return{...state,saveEvents,isBlocked:()=>blocked.current};
}
