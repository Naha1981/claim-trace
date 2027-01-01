// Pure helpers for the signed-in AI workspace landing (AiWorkspace.tsx):
// the brief that opens the thread, the attention list, the engine chip and
// plain-words error mapping. Kept free of React/DOM so they unit-test in
// node without a browser. Everything here is derived from data the signed-in
// workspace already loaded or the Assistant status endpoint — never invented.
import type { ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord } from '../../lib/engine/types';

export interface AssistantStatusView {
  available: boolean;
  reason?: string | null;
  engine?: 'assistant_service' | 'ai_model' | null;
  label?: string;
  model_answers?: { enabled: boolean; can_toggle: boolean };
  ai_model?: { model: string; provider_host: string | null } | null;
  bot?: { name: string };
  awaiting_approval?: number;
}

/** Claims a person should look at first: dispute flagged, or a status asking for review/investigation. */
export function attentionClaims(claims: ClaimPreviewRecord[]): ClaimPreviewRecord[] {
  return claims.filter((c) =>
    c.has_dispute_notice || /dispute|review|investigat|hold|escalat/i.test(c.status ?? ''));
}

/** Proposals still waiting for a person (the workspace dashboard calls them pending). */
export function pendingProposals(proposals: ClaimAgentProposalRecord[]): ClaimAgentProposalRecord[] {
  return proposals.filter((p) => p.status === 'pending');
}

/** The opening brief in the thread: counts only, worded for the data this workspace holds. */
export function workspaceBriefText(input: {
  insurer: boolean;
  pending: number;
  attention: number;
  runs: number;
}): string {
  const needs = `${input.pending} item${input.pending === 1 ? '' : 's'} need${input.pending === 1 ? 's' : ''} your OK`;
  const attention = `${input.attention} claim${input.attention === 1 ? '' : 's'} need${input.attention === 1 ? 's' : ''} attention`;
  const runs = `${input.runs} recent agent run${input.runs === 1 ? '' : 's'}`;
  return input.insurer
    ? `Here is your workspace brief. ${needs}, ${attention}, and there ${input.runs === 1 ? 'is' : 'are'} ${runs}. Ask me about a case below — answers come from your own workspace records, drafts wait for a person in Needs you, and nothing is sent or changed by asking.`
    : `Here is your sample workspace brief. ${needs}, ${attention}, and there ${input.runs === 1 ? 'is' : 'are'} ${runs} in this sample book. Ask me about a case below — answers use only this sample data, drafts wait for a person in Needs you, and nothing is sent or changed by asking.`;
}

/** One honest chip for the header: what would answer right now, including "off" and "not set up". */
export function engineChipLabel(status: AssistantStatusView | null | undefined): string {
  if (!status) return 'Checking assistant…';
  if (!status.available) {
    if (status.reason === 'switched_off') return 'Assistant switched off';
    if (status.reason === 'model_off') return 'AI model off';
    return 'Assistant not set up';
  }
  if (status.engine === 'assistant_service') return "Your organisation's Assistant copy";
  if (status.engine === 'ai_model') return status.ai_model?.model ? `AI draft · ${status.ai_model.model}` : 'AI draft for human review';
  return 'Assistant on';
}

/** Plain-words mapping for /ask refusals. The server's own message is already plain; codes add the remedy. */
export function describeAskError(code: string | undefined, message: string): string {
  const fallback = message?.trim() ? message.trim() : 'Something went wrong. Nothing was done.';
  switch (code) {
    case 'MODEL_OFF':
      return 'Model answers are switched off for this workspace. An insurer administrator can switch them on above. No model was asked.';
    case 'NOT_SET_UP':
      return 'The Assistant is not set up for this workspace yet. An administrator sets up the AI connection in Admin, AI connection. Nothing was asked.';
    case 'ASSISTANT_OFF':
      return 'The Assistant is switched off by an administrator. Nothing was asked.';
    case 'RATE_LIMIT':
      return 'Too many questions in a short space of time. Wait a few minutes and try again.';
    default:
      return fallback;
  }
}

export type { ClaimAgentRunRecord };
