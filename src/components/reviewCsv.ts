import{OUTCOME_LABELS,type SuspiciousClaim}from'../lib/engine/sixMonthReview';

/** Presentation-only escaping for the two flagged-claim CSVs. Prefix risky
 * text with an apostrophe before CSV quoting; never mutate source identity or
 * stored decisions. Spreadsheet import/re-save settings can change behaviour:
 * this is not a canonical evidence export or universal spreadsheet guarantee. */
export function reviewCsvCell(value:string|number):string{
 let text=String(value);
 if(typeof value==='string'&&(
  /^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(text)
  ||/^[\s\u0000-\u001f\u007f]*[\t\r\n]/u.test(text)
 ))text="'"+text;
 return /[",\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}
export const REVIEW_CSV_NOTICE='Spreadsheet text protection: some exported text cells receive a leading apostrophe. Source records are unchanged; this CSV is a presentation copy, not canonical evidence. Import as text and do not enable formulas.';

export function flaggedClaimsCsv(rows:SuspiciousClaim[]){
 const head=['claim_ref','policy_ref','product','status','amount_zar','claim_date','risk_tier','risk_score','rules','review_status','decision_outcome','decision_action','decision_rationale','recommended_next_step','payment_status_conflict','source_status_kinds','policy_age_days','policy_age_band'];
 return [head.join(','),...rows.map(s=>[s.claim_ref,s.policy_ref,s.product,s.status,s.amount_zar??'',s.claim_date,s.risk_tier,s.risk_score,s.rules.join('; '),s.review_status,s.decision?OUTCOME_LABELS[s.decision.outcome]:'',s.decision?.action??'',s.decision?.rationale??'',s.recommended_next_step,s.payment_status_conflict===undefined?'Not recorded':String(s.payment_status_conflict),s.source_status_kinds?.join('; ')??'Not recorded',s.policy_age_days==null?'':s.policy_age_days,s.policy_age_band??''].map(reviewCsvCell).join(','))].join('\n');
}
export function managerFlaggedClaimsCsv(rows:SuspiciousClaim[]){
 return ['claim_ref,product,status,amount_zar,risk_tier,rules,review_status,decision,reason',...rows.map(s=>[s.claim_ref,s.product,s.status,s.amount_zar??'',s.risk_tier,s.rules.join('; '),s.review_status,s.decision?OUTCOME_LABELS[s.decision.outcome]:'',s.decision?.rationale??''].map(reviewCsvCell).join(','))].join('\n');
}
