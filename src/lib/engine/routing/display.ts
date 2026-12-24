// What each status says on screen. One light, one sentence, then reasons and
// evidence on request, then the investigation view. Never "fraud-free", never
// "safe", never a verdict. ClaimTrace recommends; the insurer decides.

import type { Assessment, RecommendedRoute, RouteLight } from './types';

export interface LightDisplay {
  label: string;
  message: string;
  workflow: string;
  sentence: string;
}

export const ROUTE_DISPLAY: Record<RouteLight, LightDisplay> = {
  green: { label: 'GREEN', message: 'No flags detected', workflow: 'Normal process', sentence: 'No flags detected. Normal claims process continues.' },
  amber: { label: 'AMBER', message: 'Review after payment', workflow: 'Pay normally', sentence: 'Pay normally. A person reviews the reasons after payment.' },
  red: { label: 'RED', message: 'Human review required', workflow: 'Reviewer before payout', sentence: 'A person reviews this claim before payout. This is not a decline.' },
  not_assessed: { label: 'NOT FULLY ASSESSED', message: 'Information incomplete', workflow: 'Check data', sentence: 'Information incomplete. Check the missing data; this is not a green light.' },
};

export const ROUTE_WORD: Record<RecommendedRoute, string> = {
  normal_process: 'Normal process',
  post_payment_review: 'Post-payment review',
  pre_payout_review: 'Pre-payout human review',
  check_data: 'Check data',
};

export const CHECK_STATUS_WORD = {
  done_no_flag: 'Done, no flag',
  done_flag: 'Done, flagged',
  not_performed: 'Not performed',
  source_unavailable: 'Source unavailable',
  info_missing: 'Information missing',
  incomplete: 'Incomplete',
} as const;

/** Words this model must never show. Tested. */
export const FORBIDDEN_WORDS = /fraud-free|fraud free|\bsafe\b|fraudster|fraud proven|\bproof\b|declined by claimtrace|auto-?declin/i;

/**
 * The single plain sentence for a list row: the light's sentence plus every
 * counted reason, in catalogue order, and, when this environment could only
 * simulate a check, one short clause saying that it was not verified. Step 3:
 * the table, the card and the report all read this same counted set, so they
 * can never disagree about why a claim is on a light. A green row never reads
 * as if every check had been verified.
 */
export function oneLine(a: Assessment): string {
  const d = ROUTE_DISPLAY[a.light];
  const counted = a.checks.filter((c) => c.counted);
  const simulated = a.checks.filter((c) => c.simulated).map((c) => c.rule_name);
  const notVerified = simulated.length ? ` Not verified here: ${simulated.join('; ')}.` : '';
  if (a.light === 'not_assessed') {
    const gaps = a.checks.filter((c) => !['done_no_flag', 'done_flag', 'not_performed'].includes(c.status)).map((c) => c.rule_name);
    return `${d.message}: ${gaps.slice(0, 2).join('; ') || 'a required check could not run'}.${notVerified}`;
  }
  return `${counted.length ? `${d.message}: ${counted.map((c) => c.rule_name).join('; ')}.` : `${d.message}.`}${notVerified}`;
}

// ---- OpenUI-ready structured result -----------------------------------------
// An OpenUI renderer (none is installed in this repository yet) may only draw
// this structure. It carries ClaimTrace's own result; it never decides, and the
// only buttons are allow-listed ClaimTrace routes the viewer is permitted to use.

export const OPENUI_ACTION_ROUTES = {
  open_investigation: { method: 'GET', path: '/case-workspace' },
  red_disposition: { method: 'POST', path: '/api/v1/claim-routing/reviews/{review_id}/disposition' },
  amber_action: { method: 'POST', path: '/api/v1/claim-routing/reviews/{review_id}/action' },
} as const;
export type OpenUiActionId = keyof typeof OPENUI_ACTION_ROUTES;

export interface OpenUiNode {
  type: 'card' | 'badge' | 'text' | 'list' | 'item' | 'button';
  props: Record<string, string | number | boolean>;
  children?: OpenUiNode[];
}

export function toOpenUiSpec(a: Assessment, allowed: OpenUiActionId[], reviewId?: string): { renderer: 'openui'; decides: false; synthetic: true; root: OpenUiNode } {
  const d = ROUTE_DISPLAY[a.light];
  const reasons = a.checks.filter((c) => c.counted).map<OpenUiNode>((c) => ({ type: 'item', props: { rule_id: c.rule_id, text: c.detail } }));
  const gaps = a.checks.filter((c) => ['info_missing', 'source_unavailable', 'incomplete'].includes(c.status)).map<OpenUiNode>((c) => ({ type: 'item', props: { rule_id: c.rule_id, text: c.detail, simulated: c.simulated } }));
  const buttons: OpenUiNode[] = [];
  for (const id of allowed) {
    if (!(id in OPENUI_ACTION_ROUTES)) continue;
    if (id === 'red_disposition' && (a.light !== 'red' || !reviewId)) continue;
    if (id === 'amber_action' && (a.light !== 'amber' || !reviewId)) continue;
    const r = OPENUI_ACTION_ROUTES[id];
    buttons.push({ type: 'button', props: { action: id, method: r.method, path: r.path.replace('{review_id}', reviewId ?? '') } });
  }
  return {
    renderer: 'openui', decides: false, synthetic: true,
    root: {
      type: 'card', props: { claim_ref: a.claim_ref, catalogue_version: a.catalogue_version },
      children: [
        { type: 'badge', props: { light: a.light, label: d.label } },
        { type: 'text', props: { text: d.sentence } },
        { type: 'list', props: { title: 'Reasons' }, children: reasons },
        { type: 'list', props: { title: 'Not fully assessed' }, children: gaps },
        ...buttons,
      ],
    },
  };
}
