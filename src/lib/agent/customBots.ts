// Insurer-built bots for the Agent Operations Hub.
//
// An insurer composes a bot from the reviewed tool catalogue (taskContract.ts):
// a name, a purpose, optional instructions, 1-4 tools, an approval level, the
// roles allowed to run it and — for browser use — a playbook that ends before
// submit. Bot profile limits and the one-line rule are adapted from
// OpenMausBot (shared/bot-profile.ts, Apache-2.0); the "a customer's bots are
// data and configuration, never a fork" idea comes from its LICENSING notes.
// Pure module: callers persist, clock and audit.

import {
  APPROVAL_MODES, ContractError, TOOL_CATALOG, TOOL_IDS, defaultPlaybook, fitsOnOneLine, planApproval, validatePlaybook,
  type ApprovalMode, type BrowserStep, type ToolId,
} from './taskContract';

export const BOT_LIMITS = { name: 60, purpose: 280, instructions: 2000, tools: 4 } as const;
export const BOT_ROLES = ['head_of_forensics', 'legal_recoveries', 'finance_cfo', 'underwriter', 'compliance_dpo'] as const;
export const BOT_BUILDER_ROLES = ['head_of_forensics', 'compliance_dpo'] as const;
export const CLAIM_LENSES = ['investigator_lead', 'claims_sla_coordinator', 'document_evidence_analyst', 'entity_geospatial_analyst', 'network_payout_analyst', 'tool_integration_auditor'] as const;
export type ClaimLens = (typeof CLAIM_LENSES)[number];

export interface CustomBotSpec {
  name: string;
  purpose: string;
  instructions: string;
  tools: ToolId[];
  approval_mode: ApprovalMode;
  roles_allowed: string[];
  /** Which claims-agent rules the claim brief applies. */
  lens: ClaimLens;
  playbook?: BrowserStep[];
}

export type BotStatus = 'draft' | 'active' | 'paused';
export interface CustomBot extends CustomBotSpec {
  id: string; status: BotStatus; version: number;
  created_by: string; created_at: string; updated_at: string;
}

const text = (v: unknown, label: string, min: number, max: number, oneLine: boolean) => {
  if (typeof v !== 'string') throw new ContractError(400, 'BOT_FIELD', `${label} is required.`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw new ContractError(400, 'BOT_FIELD', `${label} must be ${min}-${max} characters.`);
  if (oneLine && !fitsOnOneLine(t)) throw new ContractError(400, 'BOT_FIELD', `${label} must fit on one line.`);
  return t;
};

export const AUTONOMY = /\b(auto[- ]?submit|submit (the|any|all) forms?|send (it|them|emails?|messages?) (automatically|without)|pay(ment)? without|approve claims?|reject claims?|repudiate|skip (the )?(approval|review)|without (human|a person|approval))\b/i;

export function validateBotSpec(raw: unknown): CustomBotSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ContractError(400, 'BOT_INVALID', 'Send the bot as an object.');
  const b = raw as Record<string, unknown>;
  const allowed = new Set(['name', 'purpose', 'instructions', 'tools', 'approval_mode', 'roles_allowed', 'lens', 'playbook']);
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new ContractError(400, 'BOT_UNKNOWN_FIELD', `Unknown field "${k}".`);
  const name = text(b.name, 'Name', 3, BOT_LIMITS.name, true);
  const purpose = text(b.purpose, 'Purpose', 10, BOT_LIMITS.purpose, true);
  const instructions = b.instructions === undefined || b.instructions === '' ? '' : text(b.instructions, 'Instructions', 1, BOT_LIMITS.instructions, false);
  if (AUTONOMY.test(instructions) || AUTONOMY.test(purpose)) throw new ContractError(400, 'BOT_AUTONOMY', 'Bots cannot be told to submit, send, pay or decide on their own. A person approves every effect.');
  if (!Array.isArray(b.tools) || b.tools.length < 1 || b.tools.length > BOT_LIMITS.tools) throw new ContractError(400, 'BOT_TOOLS', `Pick 1 to ${BOT_LIMITS.tools} tools.`);
  const tools = [...new Set(b.tools)] as ToolId[];
  for (const t of tools) if (!TOOL_IDS.includes(t)) throw new ContractError(400, 'BOT_TOOLS', `Unknown tool "${String(t)}".`);
  if (tools.includes('osint_request') && tools.length > 1) throw new ContractError(400, 'BOT_TOOLS', 'OSINT requests run on their own so the four-eyes approval stays clear.');
  const approval_mode = (b.approval_mode ?? 'ask_every_step') as ApprovalMode;
  if (!APPROVAL_MODES.includes(approval_mode)) throw new ContractError(400, 'BOT_APPROVAL', 'Approval is "ask_every_step" or "auto_read_only". There is no full-access level.');
  if (!Array.isArray(b.roles_allowed) || b.roles_allowed.length === 0) throw new ContractError(400, 'BOT_ROLES', 'Choose at least one role that may run this bot.');
  const roles_allowed = [...new Set(b.roles_allowed)] as string[];
  for (const r of roles_allowed) if (!(BOT_ROLES as readonly string[]).includes(r)) throw new ContractError(400, 'BOT_ROLES', `Unknown role "${String(r)}".`);
  const approval = planApproval(tools, approval_mode);
  if (approval.required && !approval.approvers.length) throw new ContractError(400, 'BOT_TOOLS', 'No single role can approve this tool mix. Split it into two bots.');
  const lens = (b.lens ?? 'investigator_lead') as ClaimLens;
  if (!CLAIM_LENSES.includes(lens)) throw new ContractError(400, 'BOT_LENS', 'Pick one of the six claims-agent rule sets.');
  let playbook: BrowserStep[] | undefined;
  if (tools.includes('browser_fill')) {
    const keys = Object.keys(TOOL_CATALOG.browser_fill.inputs);
    playbook = b.playbook === undefined ? defaultPlaybook('Register') : validatePlaybook(b.playbook, keys);
  } else if (b.playbook !== undefined) throw new ContractError(400, 'BOT_PLAYBOOK', 'Only bots with the browser tool take a playbook.');
  return { name, purpose, instructions, tools, approval_mode, roles_allowed, lens, ...(playbook ? { playbook } : {}) };
}

/** Starter templates an insurer can adopt and edit. */
export const BOT_TEMPLATES: Array<{ key: string; spec: CustomBotSpec }> = [
  { key: 'funeral-screener', spec: { name: 'Funeral claim screener', purpose: 'First look at a funeral claim: clocks, documents and evidence gaps for the assessor.', instructions: 'Lead with what is missing. Keep findings short.', tools: ['claim_brief', 'evidence_lookup'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics', 'legal_recoveries', 'underwriter'], lens: 'investigator_lead' } },
  { key: 'document-checker', spec: { name: 'Document consistency checker', purpose: 'Reads document findings on a claim and lists inconsistencies to review.', instructions: '', tools: ['claim_brief'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics', 'legal_recoveries'], lens: 'document_evidence_analyst' } },
  { key: 'register-check', spec: { name: 'Register look-up bot', purpose: 'Fills the public register search for a provider or company and stops before submit.', instructions: '', tools: ['browser_fill'], approval_mode: 'ask_every_step', roles_allowed: ['head_of_forensics', 'legal_recoveries'], lens: 'investigator_lead', playbook: defaultPlaybook('Register') } },
  { key: 'letter-drafter', spec: { name: 'Request letter drafter', purpose: 'Drafts a request for outstanding documents for an assessor to edit and send.', instructions: 'Plain language. No accusations.', tools: ['claim_brief', 'draft_note'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics', 'legal_recoveries'], lens: 'claims_sla_coordinator' } },
];
