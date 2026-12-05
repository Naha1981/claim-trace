import React from 'react';
import type { FindingWorksheet } from './FindingReviewWorksheet';

const ACTIONS = {
  PRIMARY_REVIEW_NOT_RECORDED: 'Record an authorised human review; no primary review is present in this snapshot.',
  FINDING_SOURCE_CHANGED: 'Reconcile the changed finding with the retained review before relying on that review.',
  CITATION_UNAVAILABLE: 'Check the unavailable evidence reference through the authorised source process; do not substitute an unrelated record.',
  CITATION_METADATA_CHANGED: 'Reconcile current citation metadata against the retained review-time metadata.',
  CITATION_HISTORY_UNKNOWN: 'Establish citation history through the authorised source process; do not infer review-time metadata from the current record.',
  CITATIONS_NOT_RECORDED: 'Check whether supporting evidence needs to be cited; this review contains no evidence references.',
  SOURCE_CHECK_REQUESTED: 'Complete the human source check requested by the retained primary review; this snapshot does not record its completion.',
  HUMAN_ESCALATION_REQUESTED: 'Arrange the human escalation requested by the retained primary review; no claim action is authorised here.',
  RECONCILIATION_REQUESTED: 'Resolve the independent reviewer’s reconciliation request through the authorised review process; the original review is not cleared.',
  SECOND_REVIEW_NOT_RECORDED: 'Confirm whether independent second review is required and arrange it if applicable; none is recorded in this snapshot.',
} as const;
export type WorksheetFollowUp = { code: keyof typeof ACTIONS; message: string; evidence_id?: string };

// Read-only projection of an already parsed same-claim worksheet. Not an input
// validator, task store, risk score, report-release gate or source authenticator.
export function worksheetFollowUps(worksheet: FindingWorksheet) {
  const items = worksheet.items.map(item => {
    const actions: WorksheetFollowUp[] = [];
    function add(code: keyof typeof ACTIONS, evidence_id?: string) { actions.push({ code, message: ACTIONS[code], ...(evidence_id === undefined ? {} : { evidence_id }) }); }
    if (!item.review) add('PRIMARY_REVIEW_NOT_RECORDED');
    if (item.review_state === 'source_changed') add('FINDING_SOURCE_CHANGED');
    for (const citation of item.citations) {
      if (citation.availability === 'unavailable') add('CITATION_UNAVAILABLE', citation.evidence_id);
      if (citation.comparison === 'metadata_changed') add('CITATION_METADATA_CHANGED', citation.evidence_id);
      if (citation.comparison === undefined || citation.comparison === 'not_captured' || !citation.review_metadata) add('CITATION_HISTORY_UNKNOWN', citation.evidence_id);
    }
    if (item.review) {
      if (!item.citations.length) add('CITATIONS_NOT_RECORDED');
      if (item.review.outcome === 'needs_source_check') add('SOURCE_CHECK_REQUESTED');
      if (item.review.outcome === 'escalate_for_review') add('HUMAN_ESCALATION_REQUESTED');
      if (item.second_review?.outcome === 'request_reconciliation') add('RECONCILIATION_REQUESTED');
      if (!item.second_review) add('SECOND_REVIEW_NOT_RECORDED');
    }
    return { finding_id: item.finding.finding_id, actions };
  });
  return { items, action_count: items.reduce((n, item) => n + item.actions.length, 0), findings_with_actions: items.filter(item => item.actions.length > 0).length };
}

export function FindingWorksheetFollowUps({ worksheet }: { worksheet: FindingWorksheet }) {
  const index = worksheetFollowUps(worksheet);
  return <section aria-label="Draft worksheet follow-up index" className="mt-3 space-y-2 rounded border p-3">
    <h5 className="font-semibold">Human follow-up index — draft snapshot</h5>
    <p className="text-xs">Derived from this prepared snapshot only; not a workflow assignment, completion record or risk ranking. This is not report clearance. No review, evidence or claim record is changed.</p>
    <p>Follow-up entries: {index.action_count} · Findings with entries: {index.findings_with_actions} of {index.items.length}. Multiple entries can refer to one finding or evidence reference; these are not unique claims or financial amounts.</p>
    {!index.items.length && <p>No findings in this snapshot. This is not report clearance or evidence that no issues exist.</p>}
    <ol className="ml-5 list-decimal space-y-2">{index.items.map((item, i) => <li key={i}>
      <p className="break-all font-semibold">Finding {item.finding_id}</p>
      {item.actions.length ? <ul className="ml-5 list-disc text-xs">{item.actions.map((action, n) => <li key={n} className="break-words"><strong>{action.code}</strong>{action.evidence_id !== undefined && <span className="break-all"> · Evidence {action.evidence_id}</span>} · {action.message}</li>)}</ul>
        : <p className="text-xs">No snapshot-specific follow-ups identified by these checks. This is not report clearance.</p>}
    </li>)}</ol>
    <p className="text-xs">Original-source authentication, custody, completeness, required approvals and report/court requirements still need separate human verification, even when no entries are listed. An explained finding or agreeing second review does not remove source-change or citation follow-ups. Prepare a fresh worksheet after authorised changes; this index cannot mark work complete.</p>
  </section>;
}
