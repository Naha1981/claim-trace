// ClaimTrace Assistant: the "brain" slot inside each insurer's Assistant service.
//
// Phase B ships one backend: a stand-in that answers from the synthetic case data using
// ClaimTrace's existing rule-based claim analysis. It calls no AI model and no network.
// The claims-agents core (Naha1981/claims-agents, Apache 2.0, 11 playbooks) plugs in here
// as another AgentBackend once its code is available to this repo. An AI provider is only
// added after the owner decides which one (decision D1); until then there is none.
import { buildDeterministicClaimAnalysis } from '../../src/lib/engine/claimsAgents';
import type { ClaimAgentId } from '../../src/lib/engine/types';
import type { BackendResult } from './policy';

export interface CaseContext {
  claim: { claim_id: string; [k: string]: unknown };
  related_evidence: unknown[];
  related_policies: unknown[];
  related_recovery_cases: unknown[];
  adapters: unknown[];
  synthetic_only: true;
}

export interface AskInput {
  tenant: string;
  botId: string;
  question: string;
  caseContext: CaseContext;
  /** Earlier turns of this conversation (text only), newest last. */
  history: Array<{ role: 'person' | 'assistant'; text: string }>;
}

export interface AgentBackend {
  id: string;
  /** True when no AI model is involved (shown to people as "stand-in answers"). */
  standIn: boolean;
  ask(input: AskInput): Promise<BackendResult>;
}

export interface BotDefinition {
  id: string;
  name: string;
  preset: 'read_only' | 'draft_only' | 'needs_approval';
  /** Which ClaimTrace claim-analysis playbook the stand-in uses. */
  playbook: ClaimAgentId;
}

/** Phase B: exactly one bot. Phase D converts the other agents into ready-made bots. */
export const CLAIMTRACE_ASSISTANT_BOT: BotDefinition = Object.freeze({
  id: 'claimtrace-assistant',
  name: 'ClaimTrace Assistant',
  preset: 'needs_approval',
  playbook: 'investigator_lead',
});

const KIND_OF: Record<string, 'hold' | 'send' | 'change_claim'> = {
  flag_human_review_hold: 'hold',
  draft_basdeo_notice: 'send',
  append_evidence_finding: 'change_claim',
};

export function standInBackend(now: () => Date = () => new Date()): AgentBackend {
  return {
    id: 'stand-in-rules',
    standIn: true,
    async ask(input) {
      const ctx = input.caseContext;
      if (ctx?.synthetic_only !== true) throw new Error('SYNTHETIC_ONLY');
      // ClaimTrace's deadline calculator needs valid dates; refuse politely instead of hanging.
      const c = ctx.claim as { submitted_at?: unknown; has_dispute_notice?: unknown; dispute_opened_at?: unknown };
      const validDate = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));
      if (!validDate(c.submitted_at) || (c.has_dispute_notice === true && !validDate(c.dispute_opened_at))) {
        return { reply: `Sample case ${ctx.claim.claim_id} is missing a date ClaimTrace needs (submitted or dispute date). Fix the case record, then ask again.`, indicators: [], sources: [], proposed_steps: [], stand_in: true };
      }
      const result = buildDeterministicClaimAnalysis({
        agentId: CLAIMTRACE_ASSISTANT_BOT.playbook,
        claim: ctx.claim as never,
        userPrompt: input.question,
        relatedEvidence: ctx.related_evidence as never,
        relatedPolicies: ctx.related_policies as never,
        relatedRecoveryCases: ctx.related_recovery_cases as never,
        adapters: ctx.adapters as never,
        referenceNowIso: now().toISOString(),
      });
      const b = result.brief;
      const indicators = b.findings.map((f) => `${f.summary} (${f.coverage_status})`);
      const lines = [
        `Sample case ${ctx.claim.claim_id}. SYNTHETIC DATA, no real people.`,
        indicators.length ? `${indicators.length} indicator(s) to look at.` : 'No indicators found in the sample data for this case.',
        b.conflicting_or_missing_info.length ? `Missing or unclear: ${b.conflicting_or_missing_info.slice(0, 3).map((t) => t.replace(/\.+$/, '')).join('; ')}.` : '',
        b.innocent_explanations.length ? `Possible innocent explanation: ${b.innocent_explanations[0]}` : '',
        `Suggested next step for a person: ${b.suggested_next_human_step}`,
        'These are leads, not findings. A person decides.',
      ].filter(Boolean);
      return {
        reply: lines.join('\n'),
        indicators,
        sources: b.audit_references.slice(0, 8),
        proposed_steps: result.proposals.map((p) => ({
          kind: KIND_OF[p.proposal_type] ?? 'change_claim',
          title: p.title,
          why: p.rationale,
          draft: p.proposed_payload.notice_text,
        })),
        stand_in: true,
      };
    },
  };
}
