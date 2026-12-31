// ClaimTrace Assistant: the "brain" slot inside each insurer's Assistant service.
//
// Today there is one backend: a stand-in that answers from the synthetic case data using
// ClaimTrace's existing rule-based claim analysis. It calls no AI model and no network.
// The claims-agents core (Naha1981/claims-agents, Apache 2.0, 11 playbooks) plugs in here
// as another AgentBackend once its code is available to this repo. An AI provider is only
// added after the owner decides which one (decision D1); until then there is none.
import { buildDeterministicClaimAnalysis } from '../../src/lib/engine/claimsAgents';
import { lintOutboundMessage } from '../../src/lib/engine/lint';
import type { ClaimAgentFinding, ClaimAgentId } from '../../src/lib/engine/types';
import type { BackendResult } from './policy';

/** Minimal facts about other sample cases in the same workspace (for "Find connections"). */
export interface PeerCase { claim_id: string; parlour_name?: string; certifier_cluster_id?: string | null; avs_r_status?: string }

export interface CaseContext {
  claim: { claim_id: string; [k: string]: unknown };
  related_evidence: unknown[];
  related_policies: unknown[];
  related_recovery_cases: unknown[];
  adapters: unknown[];
  peers?: PeerCase[];
  /** Provenance marker: built by the signed-in tenant's own store (never supplied by a client). */
  synthetic_only: true;
  /** Which data the context came from; wording follows it. Absent = synthetic (older callers/tests). */
  data_mode?: 'synthetic' | 'insurer';
}

/** The six big task buttons, plus a free question. */
export const TASKS = {
  check_claim: { label: 'Check a claim', question: 'Check this claim. Which indicators should a person look at?' },
  find_connections: { label: 'Find connections', question: 'Which other sample cases share a doctor, parlour or pattern with this one?' },
  verify_professional: { label: 'Verify a doctor, lawyer or parlour', question: 'Which doctor, lawyer or parlour on this case should a person check on a public register?' },
  review_document: { label: 'Review a document', question: 'Review the documents on this case. What needs a closer look?' },
  draft_letter: { label: 'Draft a letter', question: 'Draft the letter this case needs. Nothing is sent.' },
  explain_lead: { label: 'Explain a lead', question: 'Explain in plain words why this case is a lead, and what could explain it innocently.' },
  ask: { label: 'Ask', question: '' },
} as const;
export type TaskId = keyof typeof TASKS;
export const isTask = (t: unknown): t is TaskId => typeof t === 'string' && Object.prototype.hasOwnProperty.call(TASKS, t);

export interface AskInput {
  tenant: string;
  botId: string;
  /** The bot's full definition (ready-made or insurer-built), resolved by the insurer's service. */
  bot?: BotDefinition;
  /** Group room: a short answer from this bot; the ClaimTrace Assistant gives the full one. */
  brief?: boolean;
  task: TaskId;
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

export type BotPresetId = 'read_only' | 'draft_only' | 'needs_approval';
export type WorkTask = Exclude<TaskId, 'ask'>;
export const WORK_TASKS = (Object.keys(TASKS) as TaskId[]).filter((t): t is WorkTask => t !== 'ask');

export interface BotDefinition {
  id: string;
  name: string;
  /** One plain line: what the bot is for. */
  job: string;
  preset: BotPresetId;
  /** Which ClaimTrace claim-analysis rule set answers for this bot. */
  playbook: ClaimAgentId;
  /** 'own': ClaimTrace has a rule set for this specialist. 'general': it uses the general claim
   *  rules, narrowed to its area, until its own rule set is built (said in every answer). */
  rules: 'own' | 'general';
  /** Indicator codes (prefixes) this bot looks at. Empty or missing: everything its rule set finds. */
  focus?: string[];
  special?: 'registers' | 'privacy';
  /** The task buttons this bot handles. A free question is always allowed. */
  tasks: WorkTask[];
  /** The specialist this bot comes from in server/insuranceTeam.json. */
  team_id?: string;
}

/** The lead bot. In the group room it speaks last and is the only one that raises cards. */
export const CLAIMTRACE_ASSISTANT_BOT: BotDefinition = Object.freeze({
  id: 'claimtrace-assistant',
  name: 'ClaimTrace Assistant',
  job: 'Checks a case end to end and suggests the next step for a person.',
  preset: 'needs_approval',
  playbook: 'investigator_lead',
  rules: 'own',
  tasks: [...WORK_TASKS],
  team_id: '0cda9aa4-727c-4862-a9ec-9f3c5f0e827b',
}) as BotDefinition;

/** The ready-made bots: ClaimTrace's existing specialists (server/insuranceTeam.json), one each. */
export const READY_MADE_BOTS: readonly BotDefinition[] = Object.freeze([
  CLAIMTRACE_ASSISTANT_BOT,
  { id: 'investigator-lead', name: 'Investigator Lead & Evidence Pack', job: 'Pulls the indicators together and drafts what the investigator needs.', preset: 'draft_only', playbook: 'investigator_lead', rules: 'own', tasks: ['check_claim', 'explain_lead', 'review_document', 'draft_letter'], team_id: 'd50283cd-24ce-48d7-b436-19ac3e1f97c3' },
  { id: 'claims-sla', name: 'Claims SLA & Completeness', job: 'Tracks response deadlines and missing documents; drafts the claimant letter.', preset: 'draft_only', playbook: 'claims_sla_coordinator', rules: 'own', tasks: ['check_claim', 'draft_letter'], team_id: '6874a011-ea60-4905-ad70-4d9c8ea84440' },
  { id: 'document-evidence', name: 'Document Evidence', job: 'Reads the documents on a case and lists what needs a closer look.', preset: 'read_only', playbook: 'document_evidence_analyst', rules: 'own', tasks: ['check_claim', 'review_document'], team_id: '1616c155-c61f-4deb-8aa1-c59da05042f0' },
  { id: 'entity-geospatial', name: 'Entity & Geospatial', job: 'Looks at places, offices and doctor groups that recur across claims.', preset: 'read_only', playbook: 'entity_geospatial_analyst', rules: 'own', tasks: ['check_claim', 'find_connections'], team_id: '8cd10a12-cead-4097-a8a3-56e0cc03d276' },
  { id: 'network-payout', name: 'Network, Timeline & Payout Pattern', job: 'Looks at bank accounts, timing and shared links between claims.', preset: 'read_only', playbook: 'network_payout_analyst', rules: 'own', tasks: ['check_claim', 'find_connections', 'explain_lead'], team_id: '50830a36-635e-4059-8dc6-4880576130c5' },
  { id: 'integration-auditor', name: 'Tool & Integration Auditor', job: 'Says which checks were live and which were simulated.', preset: 'read_only', playbook: 'tool_integration_auditor', rules: 'own', tasks: ['check_claim'], team_id: '763f23bb-8743-4096-95fc-65d416a4094a' },
  { id: 'consent-interest', name: 'Consent & Insurable Interest', job: 'Looks at who is paid against who claimed, and early claims.', preset: 'read_only', playbook: 'investigator_lead', rules: 'general', focus: ['PRE_EFT_AVSR', 'EARLY_CLAIM'], tasks: ['check_claim', 'explain_lead'], team_id: '3197c01d-4023-4444-9cd7-89db2c0a4d65' },
  { id: 'estate-benefit', name: 'Estate & Benefit Authority', job: 'Looks at who should receive the payout and whether the person may be alive.', preset: 'read_only', playbook: 'investigator_lead', rules: 'general', focus: ['PRE_EFT_AVSR', 'LIVING_PERSON'], tasks: ['check_claim', 'explain_lead'], team_id: '857f1d50-8f48-429a-8101-11178fb93bc0' },
  { id: 'agent-remuneration', name: 'Agent Remuneration Auditor', job: 'Looks at early claims and selling-agent changes.', preset: 'read_only', playbook: 'network_payout_analyst', rules: 'general', focus: ['EARLY_CLAIM'], tasks: ['check_claim', 'find_connections'], team_id: '1459a373-1b95-45d1-b51a-8b87b048cc05' },
  { id: 'public-source-research', name: 'Authorised Public-Source Research', job: 'Prepares register checks on the six approved public sites for a person to do.', preset: 'draft_only', playbook: 'investigator_lead', rules: 'general', special: 'registers', tasks: ['verify_professional'], team_id: '8accf538-289b-4bb7-b0ce-94aa2be77207' },
  { id: 'privacy-assurance', name: 'Privacy Assurance', job: 'Says what case data an answer used and confirms nothing left ClaimTrace.', preset: 'read_only', playbook: 'tool_integration_auditor', rules: 'general', special: 'privacy', tasks: ['check_claim'], team_id: '0e5f1bab-bc1e-4233-baf6-d4a3e450f7aa' },
] as BotDefinition[]);

/** The group room's starting members (an administrator can add or remove ready-made bots). */
export const DEFAULT_ROOM_IDS: readonly string[] = Object.freeze(['claimtrace-assistant', 'claims-sla', 'document-evidence', 'entity-geospatial', 'network-payout', 'integration-auditor']);
export const ROOM_BOTS: readonly BotDefinition[] = Object.freeze(DEFAULT_ROOM_IDS.map((id) => READY_MADE_BOTS.find((b) => b.id === id)!));

export function botById(id: unknown): BotDefinition | undefined {
  return READY_MADE_BOTS.find((b) => b.id === id);
}

/** Short plain-English line per indicator (the full text stays in the audit log). */
const PLAIN_TEXT: Record<string, (f: ClaimAgentFinding) => string> = {
  PPR_2A8_INITIAL_SLA_BREACH: () => 'The 2-working-day first response time has passed.',
  PPR_2A8_DISPUTE_CLOCK_ACTIVE: (f) => `Dispute deadline running: ${/(\d+) biz day/.exec(f.summary)?.[1] ?? 'few'} working day(s) left.`,
  PPR_2A8_DISPUTE_CLOCK_BREACHED: () => 'The 14-working-day dispute deadline has passed.',
  PPR_2A8_CLOCK_WITHIN_WINDOW: () => 'Response deadlines are on track.',
  BI1663_BOX24_WORD_OF_MOUTH: (f) => `Death reported by a non-family informant${/(\d+) days/.exec(f.summary) ? `, registered ${/(\d+) days/.exec(f.summary)![1]} days later` : ''}.`,
  VAULT_CUSTODY_LINKED: () => 'A sealed document in the evidence vault relates to this case.',
  LIVING_PERSON_INDICATOR: () => 'A sample signal suggests the person may still be active. Needs a callback check.',
  ENTITY_CLUSTER_OR_DHA_OUTLIER: (f) => (/CERT-CLU-\w+/.test(f.summary) ? `The certifying doctor group ${/CERT-CLU-\w+/.exec(f.summary)![0]} appears on other claims.` : 'The death was registered at an unusual Home Affairs office.'),
  PRE_EFT_AVSR_MISMATCH: () => 'Bank account holder did not match the claimant.',
  PRE_EFT_AVSR_UNVERIFIED: () => 'Bank account holder is not yet confirmed.',
  EARLY_CLAIM_OR_INTERMEDIARY_CHURN: () => 'Early claim after the policy started, or the selling agent changed recently.',
  GREEN_LANE_CORROBORATION_NOMINAL: () => 'Nothing unusual found in this area.',
  INTEGRATION_SIMULATED_BOUNDARY: () => 'Bureau checks are simulated in this sample, not live.',
};
// A Map, not a property lookup: a code such as "constructor" can never reach an inherited function.
const PLAIN = new Map(Object.entries(PLAIN_TEXT));
export function plainIndicator(f: ClaimAgentFinding): string {
  const fn = PLAIN.get(f.reason_code);
  if (fn) return fn(f);
  const first = f.summary.split(/(?<=\.)\s/)[0];
  return first.length > 140 ? `${first.slice(0, 137)}…` : first;
}

const KIND_OF: Record<string, 'hold' | 'send' | 'change_claim'> = {
  flag_human_review_hold: 'hold',
  draft_basdeo_notice: 'send',
  append_evidence_finding: 'change_claim',
};

type Step = { kind: string; title: string; why: string; summary: string; draft?: string; register?: string };

function analyse(ctx: CaseContext, playbook: ClaimAgentId, question: string, now: Date) {
  return buildDeterministicClaimAnalysis({
    agentId: playbook,
    claim: ctx.claim as never,
    userPrompt: question,
    relatedEvidence: ctx.related_evidence as never,
    relatedPolicies: ctx.related_policies as never,
    relatedRecoveryCases: ctx.related_recovery_cases as never,
    adapters: ctx.adapters as never,
    referenceNowIso: now.toISOString(),
  });
}

function stepsFrom(result: ReturnType<typeof analyse>, claim: Record<string, unknown>): Step[] {
  return result.proposals.map((p) => {
    const kind = KIND_OF[p.proposal_type] ?? 'change_claim';
    const summary = kind === 'hold'
      ? `${claim.avs_r_status === 'MISMATCH' ? 'Bank account holder did not match the claimant' : 'Bank account holder not yet confirmed'}. Hold payment until a person checks?`
      : kind === 'send'
        ? 'Letter to the claimant about the review. Nothing is sent until you approve.'
        : 'Save this check to the evidence vault?';
    return { kind, title: p.title, why: p.rationale, summary, draft: p.proposed_payload.notice_text };
  });
}

function parlourLetter(claimId: string, parlour: string): string | null {
  const text = [
    `Dear ${parlour},`,
    '',
    `We are completing the standard documentary review for claim ${claimId}.`,
    'Please send us a copy of your invoice and the burial order for this funeral.',
    'This is a routine request made on every claim of this type.',
    '',
    'Kind regards,',
    'Claims Department',
  ].join('\n');
  return lintOutboundMessage(text).ok ? text : null;
}

export function standInBackend(now: () => Date = () => new Date()): AgentBackend {
  return {
    id: 'stand-in-rules',
    standIn: true,
    async ask(input) {
      const ctx = input.caseContext;
      if (ctx?.synthetic_only !== true) throw new Error('SYNTHETIC_ONLY');
      const claim = ctx.claim as Record<string, unknown> & { claim_id: string };
      // ClaimTrace's deadline calculator needs valid dates; refuse politely instead of hanging.
      const validDate = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));
      if (!validDate(claim.submitted_at) || (claim.has_dispute_notice === true && !validDate(claim.dispute_opened_at))) {
        return { reply: `${ctx.data_mode === 'insurer' ? 'Case' : 'Sample case'} ${claim.claim_id} is missing a date ClaimTrace needs (submitted or dispute date). Fix the case record, then ask again.`, indicators: [], sources: [], proposed_steps: [], stand_in: true };
      }
      const bot = input.bot ?? botById(input.botId) ?? CLAIMTRACE_ASSISTANT_BOT;
      const task: TaskId = isTask(input.task) ? input.task : 'ask';
      const t = now();
      const id = claim.claim_id;
      const inFocus = (f: ClaimAgentFinding) => !bot.focus?.length || bot.focus.some((code) => f.reason_code.startsWith(code));
      const general = bot.rules === 'general' ? 'I use ClaimTrace\'s general claim rules for my area; my own rule set is not built yet.' : '';

      // Privacy Assurance: what this answer used, and confirmation that nothing left ClaimTrace.
      if (bot.special === 'privacy') {
        const fields = Object.keys(claim).length;
        const lines = [
          `${id}: this answer used ${fields} fields of ${ctx.data_mode === 'insurer' ? 'one case in this workspace' : 'one sample case'}, ${ctx.related_evidence.length} document record(s) and ${ctx.related_policies.length} policy record(s).`,
          'Nothing left ClaimTrace: no AI model, no outside service, nothing sent.',
          ctx.data_mode === 'insurer' ? 'Bureau checks are as recorded on this case.' : 'Bureau checks are simulated in this sample, not live.',
        ];
        return { reply: [...lines, general].filter(Boolean).join('\n'), indicators: lines.slice(1), sources: [], proposed_steps: [], stand_in: true };
      }

      // Group room: a short answer from this bot's own area; the Assistant gives the full one.
      if (input.brief && bot.id !== CLAIMTRACE_ASSISTANT_BOT.id && bot.special !== 'registers') {
        const r = analyse(ctx, bot.playbook, input.question, t);
        const lines = r.brief.findings.filter(inFocus).map(plainIndicator);
        return {
          reply: [lines.length ? lines.slice(0, 3).join('\n') : 'Nothing in my area for this case.', general].filter(Boolean).join('\n'),
          indicators: lines, sources: r.brief.audit_references.slice(0, 4), proposed_steps: [], stand_in: true,
        };
      }

      const full = analyse(ctx, bot.playbook, input.question, t);
      const b = full.brief;
      // Most decision-relevant first: contradicted, then unconfirmed, then confirmed facts.
      const rank: Record<string, number> = { Contradicted: 0, Unverified: 1, Unavailable: 2, Verified: 3 };
      const indicators = b.findings
        .filter((f) => (bot.playbook === 'tool_integration_auditor' || f.reason_code !== 'INTEGRATION_SIMULATED_BOUNDARY') && inFocus(f))
        .map((f, i) => ({ f, i }))
        .sort((x, y) => (rank[x.f.coverage_status] ?? 9) - (rank[y.f.coverage_status] ?? 9) || x.i - y.i)
        .map(({ f }) => plainIndicator(f));
      const sources = b.audit_references.slice(0, 8);
      const tail = 'Leads, not findings. A person decides.';
      const done = (reply: string[], steps: Step[], inds = indicators) => ({ reply: [...reply, general, tail].filter(Boolean).join('\n'), indicators: inds, sources, proposed_steps: steps, stand_in: true });

      // Public-source research only prepares register checks, whatever was asked.
      switch (bot.special === 'registers' ? 'verify_professional' : task) {
        case 'find_connections': {
          const peers = (ctx.peers ?? []).filter((p) => p.claim_id !== id);
          const doctor = typeof claim.certifier_cluster_id === 'string' ? claim.certifier_cluster_id : null;
          const sameDoctor = doctor ? peers.filter((p) => p.certifier_cluster_id === doctor).map((p) => p.claim_id) : [];
          const sameParlour = peers.filter((p) => p.parlour_name && p.parlour_name === claim.parlour_name).map((p) => p.claim_id);
          const links = [
            sameDoctor.length ? `Same certifying doctor group (${doctor}) as ${sameDoctor.join(', ')}.` : '',
            sameParlour.length ? `Same parlour (${String(claim.parlour_name)}) as ${sameParlour.join(', ')}.` : '',
          ].filter(Boolean);
          return done([`${id}: ${links.length ? `${links.length} connection(s) in ${ctx.data_mode === 'insurer' ? 'this workspace' : 'the sample book'}.` : `no shared doctor or parlour in ${ctx.data_mode === 'insurer' ? 'this workspace' : 'the sample book'}.`}`, ...links, links.length ? 'Shared links are common and often innocent. Look at them together before deciding anything.' : ''], [], links);
        }
        case 'verify_professional': {
          const steps: Step[] = [];
          if (typeof claim.certifier_cluster_id === 'string') {
            steps.push({ kind: 'verify', register: 'hpcsa', title: `Verify certifying doctor (${claim.certifier_cluster_id}) on the HPCSA register`, why: 'The certifying doctor group appears on more than one sample claim.', summary: 'The register page is ready. You do the check and record the result.' });
          }
          if (typeof claim.parlour_name === 'string' && claim.parlour_name) {
            steps.push({ kind: 'verify', register: 'cipc', title: `Verify ${claim.parlour_name} on BizPortal (CIPC)`, why: 'Confirm the parlour is a registered business before relying on its documents.', summary: 'Check the parlour is a registered business. You record the result.' });
          }
          return done([`${id}: ${steps.length} check(s) ready for a person.`, 'ClaimTrace opens the official register. You do the check, then record what you found.'], steps);
        }
        case 'review_document': {
          const docs = ctx.related_evidence as Array<{ evidence_id?: string; title?: string; evidence_tag?: string }>;
          const lines = docs.slice(0, 5).map((d) => `${d.evidence_id ?? 'Document'}: ${d.title ?? 'untitled'}${d.evidence_tag ? ` (${d.evidence_tag})` : ''}.`);
          const docFindings = b.findings.filter((f) => /BI1663|VAULT|VISUAL/.test(f.reason_code)).map(plainIndicator);
          return done([`${id}: ${docs.length ? `${docs.length} document(s) on this case.` : `no documents attached to this ${ctx.data_mode === 'insurer' ? '' : 'sample '}case.`}`, ...lines, ...docFindings], [], docFindings);
        }
        case 'draft_letter': {
          const steps: Step[] = stepsFrom(full, claim).filter((s) => s.kind === 'send');
          const parlour = typeof claim.parlour_name === 'string' ? claim.parlour_name : '';
          const letter = parlour ? parlourLetter(id, parlour) : null;
          if (letter) steps.unshift({ kind: 'send', title: `Email ${parlour}: request invoice and burial order`, why: 'Routine document request; checks the funeral took place as claimed.', summary: 'Ask the parlour for its invoice. Nothing is sent until you approve.', draft: letter });
          return done([`${id}: ${steps.length} draft(s) ready to review.`, 'Nothing is sent. You review each draft and approve or decline.'], steps);
        }
        case 'explain_lead': {
          return done([
            `Why ${id} is a lead:`,
            ...indicators.slice(0, 3).map((x) => `• ${x}`),
            b.innocent_explanations.length ? `Could be innocent: ${b.innocent_explanations[0]}` : '',
            b.what_would_resolve.length ? `What would settle it: ${b.what_would_resolve[0]}` : '',
          ], []);
        }
        case 'check_claim':
        case 'ask':
        default: {
          return done([
            `${id}: ${indicators.length ? `${indicators.length} indicator(s) to look at.` : ctx.data_mode === 'insurer' ? 'no indicators in this case.' : 'no indicators in the sample data.'}`,
            ...indicators.slice(0, 4).map((x) => `• ${x}`),
            `Next step for a person: ${b.suggested_next_human_step}`,
          ], stepsFrom(full, claim));
        }
      }
    },
  };
}
