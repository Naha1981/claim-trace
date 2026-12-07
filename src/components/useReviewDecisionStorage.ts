import React from 'react';
import {OUTCOME_LABELS,type Decisions} from '../lib/engine/sixMonthReview';

const READ_FAILURE='The local decisions could not be read. Review and money edits are blocked. Preserve existing browser records and reload/reconcile the original source; do not replace unreadable decisions with defaults.';
export const DECISION_SAVE_FAILURE='The local decision save could not be verified. Stored records may have changed; the displayed decisions were not advanced. Review and money edits are blocked. Keep your draft and reload/reconcile before retrying. A compound sample/clear operation may be incomplete; no rollback or automatic retry was performed.';
export const REVIEW_WRITE_BLOCKED='Review changes are blocked. Check the decision/ledger storage warnings and reconcile original records before retrying; no success is confirmed.';
function readable(value:unknown):value is Decisions{
 return Boolean(value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).every(d=>d&&typeof d==='object'&&!Array.isArray(d)
  &&typeof d.outcome==='string'&&Object.hasOwn(OUTCOME_LABELS,d.outcome)
  &&['accept','reject','escalate'].includes(d.action)&&typeof d.rationale==='string'&&typeof d.decided_at==='string'));
}
// Keep exact own source references, without inheriting decisions for references
// such as constructor. No alias resolution or trust/approval is inferred.
const ownDecisions=(value:Decisions):Decisions=>Object.assign(Object.create(null),value);
function read(key:string):{decisions:Decisions;decisionError:string}{
 try{const raw=localStorage.getItem(key);const value:unknown=raw===null?{}:JSON.parse(raw);if(!readable(value))throw Error('Unreadable decisions');return{decisions:ownDecisions(value),decisionError:''};}
 catch{return{decisions:ownDecisions({}),decisionError:READ_FAILURE};}
}
/** Stable-key mounted-context acknowledgment only. Not durable/CAS/multi-key
 * storage, source authentication, delegated Finance authority or approval. */
export function useReviewDecisionStorage(key:string){
 const[state,setState]=React.useState(()=>read(key));const blocked=React.useRef(Boolean(state.decisionError));
 const saveDecisions=(decisions:Decisions):boolean=>{
  if(blocked.current)return false;
  try{
   if(!readable(decisions))throw Error('Unreadable decision intent');
   const serialized=JSON.stringify(decisions);localStorage.setItem(key,serialized);
   if(localStorage.getItem(key)!==serialized)throw Error('Decision acknowledgment mismatch');
   setState({decisions:ownDecisions(decisions),decisionError:''});return true;
  }catch{blocked.current=true;setState(previous=>({...previous,decisionError:DECISION_SAVE_FAILURE}));return false;}
 };
 return{...state,saveDecisions,isBlocked:()=>blocked.current};
}
