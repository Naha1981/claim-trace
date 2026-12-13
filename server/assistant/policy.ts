// ClaimTrace Assistant: what a bot may and may not do (owner rules 1, 5, 10).
//
// Rule 1: no bot ever sends, pays, holds, contacts anyone or changes a claim. It can only
// PROPOSE. A proposal does nothing until a person with the right role clicks Approve in
// ClaimTrace, and even then the Assistant executes nothing itself: the approved step is
// carried out by a person through ClaimTrace's normal screens.
import { lintAccusatoryLanguage } from '../../src/lib/engine/lint';

export type BotPreset = 'read_only' | 'draft_only' | 'needs_approval';

export const PRESETS: Record<BotPreset, { label: string; plain: string; mayDraft: boolean; mayPropose: boolean }> = {
  read_only: { label: 'Read only', plain: 'Answers questions. Raises no cards.', mayDraft: false, mayPropose: false },
  draft_only: { label: 'Draft only', plain: 'Can also write drafts and register checks for a person.', mayDraft: true, mayPropose: false },
  needs_approval: { label: 'Needs approval', plain: 'Can also suggest a payment hold or a claim note. A person approves each one.', mayDraft: true, mayPropose: true },
};

/** Every kind of step that would touch the outside world or a claim. Only ever a proposal. */
export const EXTERNAL_ACTION_KINDS = ['send', 'pay', 'hold', 'contact', 'change_claim'] as const;
export type ExternalActionKind = (typeof EXTERNAL_ACTION_KINDS)[number];
/** A check a PERSON does on an approved public register, then records the result. Not an action. */
export const HUMAN_CHECK_KINDS = ['verify'] as const;
export type CardKind = ExternalActionKind | (typeof HUMAN_CHECK_KINDS)[number];
export type VerifyResult = 'found' | 'not_found' | 'unclear';

export interface ProposedStep {
  kind: CardKind;
  case_id: string;
  title: string;
  why: string;
  /** One short plain sentence for the card (sketch style). */
  summary?: string;
  draft?: string;
  /** verify cards only: which approved register (see allowlist.ts). */
  register?: string;
}

export interface Proposal extends ProposedStep {
  proposal_id: string;
  status: 'awaiting_approval' | 'approved' | 'declined' | 'recorded';
  executed: false;
  result?: VerifyResult;
  created_at: string;
  bot_id: string;
  decided_by?: string;
  decided_at?: string;
  /** Who raised the card: a person's request, or a scheduled task (drafts only, always waits for a person). */
  source?: 'person' | 'schedule';
  schedule_id?: string;
  /** Check cards: a person reported that the register's page looks different. Then "Not found"
   *  cannot be recorded on this card (a changed page never shows that someone is not registered). */
  page_changed?: { at: string; by: string };
  /** Check cards: what the person recorded after searching the register themselves: the page they
   *  searched (on that register's own site), when, and their screenshot with its SHA-256 fingerprint. */
  evidence?: { url: string | null; at: string; shot: string | null; shot_sha256: string | null };
}

export interface BackendResult {
  reply: string;
  indicators?: string[];
  proposed_steps?: unknown[];
  sources?: string[];
  stand_in?: boolean;
  [k: string]: unknown;
}

export class PolicyViolation extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

/** Words the Assistant may never show (owner wording rule): leads, indicators, patterns only. */
const BANNED_PHRASES: RegExp[] = [/\bfraud\s+proven\b/i, /\bproven\s+fraud\b/i, /\bfraudsters?\b/i, /\bproof\b/i];

export function wordingProblems(text: string): string[] {
  const out = BANNED_PHRASES.filter((r) => r.test(text)).map((r) => r.source);
  const acc = lintAccusatoryLanguage(text);
  return [...out, ...acc.violations];
}

/** Which cards each preset may raise. Every card still waits for a person; none is ever executed. */
export function presetAllows(preset: BotPreset, kind: CardKind, hasDraft: boolean): boolean {
  const p = PRESETS[preset];
  if (p.mayPropose) return true;
  if (!p.mayDraft) return false;
  // Draft only: a draft letter for a person to review (it must carry the draft), or a register check a person does.
  return kind === 'verify' || (kind === 'send' && hasDraft);
}

const isKind = (k: unknown): k is CardKind => typeof k === 'string' && ([...EXTERNAL_ACTION_KINDS, ...HUMAN_CHECK_KINDS] as readonly string[]).includes(k);
const REGISTERS = ['hpcsa', 'lpc', 'fsca', 'cipc', 'saflii', 'municipal'];

/**
 * Takes whatever a backend (stand-in rules today, claims-agents later) returned and makes it safe:
 *  - refuses any result that claims something was executed, sent, paid, held or contacted;
 *  - turns every requested step into a proposal awaiting a person's approval (or drops it if the
 *    bot's preset does not allow proposals);
 *  - refuses a reply that breaks the wording rule.
 */
export function sanitizeBackendResult(raw: BackendResult, ctx: { preset: BotPreset; botId: string; caseId: string; now: () => Date; newId: () => string }): { reply: string; indicators: string[]; sources: string[]; proposals: Proposal[]; stand_in: boolean } {
  if (!raw || typeof raw !== 'object' || typeof raw.reply !== 'string') throw new PolicyViolation('BAD_BACKEND_RESULT', 'The assistant service returned an unreadable answer.');
  for (const k of ['executed', 'actions_executed', 'actions_taken', 'sent', 'paid', 'held', 'contacted']) {
    const v = (raw as Record<string, unknown>)[k];
    if (v === true || (Array.isArray(v) && v.length) || (typeof v === 'number' && v > 0)) {
      throw new PolicyViolation('EXECUTION_REFUSED', 'The assistant service reported acting on its own. Nothing was accepted; bots may only propose.');
    }
  }
  const steps = Array.isArray(raw.proposed_steps) ? raw.proposed_steps : [];
  const proposals: Proposal[] = [];
  for (const s of steps.slice(0, 5)) {
    const o = (s ?? {}) as Record<string, unknown>;
    if (o.executed === true) throw new PolicyViolation('EXECUTION_REFUSED', 'A proposed step was marked as already done. Refused.');
    if (!isKind(o.kind)) continue;
    const title = String(o.title ?? '').slice(0, 160);
    const why = String(o.why ?? '').slice(0, 600);
    const draft = o.draft === undefined ? undefined : String(o.draft).slice(0, 4000);
    if (!presetAllows(ctx.preset, o.kind, !!draft?.trim())) continue;
    const summary = o.summary === undefined ? undefined : String(o.summary).slice(0, 160);
    const register = o.kind === 'verify' ? String(o.register ?? '') : undefined;
    if (o.kind === 'verify' && !REGISTERS.includes(register!)) continue; // checks only on the six approved registers
    const text = `${title}\n${why}\n${summary ?? ''}\n${draft ?? ''}`;
    if (wordingProblems(text).length) continue;
    proposals.push({
      proposal_id: ctx.newId(), kind: o.kind, case_id: ctx.caseId, title, why, draft,
      ...(summary ? { summary } : {}), ...(register ? { register } : {}),
      status: 'awaiting_approval', executed: false, created_at: ctx.now().toISOString(), bot_id: ctx.botId,
    });
  }
  const reply = raw.reply.slice(0, 6000);
  if (wordingProblems(reply).length) throw new PolicyViolation('WORDING_REFUSED', 'The answer used wording ClaimTrace does not allow (leads and indicators only). It was not shown.');
  const indicators = (Array.isArray(raw.indicators) ? raw.indicators : []).map((x) => String(x).slice(0, 300)).filter((x) => !wordingProblems(x).length).slice(0, 12);
  const sources = (Array.isArray(raw.sources) ? raw.sources : []).map((x) => String(x).slice(0, 200)).slice(0, 12);
  return { reply, indicators, sources, proposals, stand_in: raw.stand_in === true };
}
