// ClaimTrace Assistant bots: the ready-made bots, insurer-built bots, review and the stop switches
// (owner rule 6). Pure module: the insurer's own Assistant service stores the state on its own disk,
// so one insurer's bots, settings and usage never mix with another's (owner rule 2).
//
//  - Insurer-built bots start from a template or a ready-made bot, are saved as a DRAFT, sent for
//    review, and published only by a DIFFERENT person. A bot that may suggest a payment hold
//    ("Needs approval") must be published by Compliance.
//  - Per-bot limits: permission level, which task buttons, who may use it, answers per hour and per day.
//  - Stop one bot or all bots at once. A stop takes effect on the next question.
//  - Instructions are saved for when an AI model is switched on (decision D1). Today every answer
//    comes from ClaimTrace's own rules, whatever the instructions say.
import { AUTONOMY } from '../../src/lib/agent/customBots';
import { TEMPLATES } from '../../src/lib/agent/marketplaceTemplates';
import type { RoleId } from '../../src/lib/engine/types';
import { READY_MADE_BOTS, DEFAULT_ROOM_IDS, WORK_TASKS, botById, type BotDefinition, type BotPresetId, type TaskId, type WorkTask } from './backend';
import { PRESETS, wordingProblems } from './policy';

export const ALL_ROLES: readonly RoleId[] = ['head_of_forensics', 'legal_recoveries', 'finance_cfo', 'underwriter', 'compliance_dpo'];
/** May build bots and send them for review. */
export const BUILD_ROLES: readonly RoleId[] = ['head_of_forensics', 'compliance_dpo'];
/** May publish a bot someone else built. "Needs approval" bots: Compliance only. */
export const REVIEW_ROLES: readonly RoleId[] = ['head_of_forensics', 'compliance_dpo'];
/** May press stop (one bot or all). Starting again needs a builder role. */
export const STOP_ROLES: readonly RoleId[] = ['head_of_forensics', 'legal_recoveries', 'underwriter', 'compliance_dpo'];

export const LIMITS = { name: [3, 60], job: [10, 160], instructions: 2000, per_hour: [1, 120], per_day: [1, 2000], custom_bots: 50 } as const;
const READY_DEFAULTS = { per_hour: 60, per_day: 500 };
const CUSTOM_DEFAULTS = { per_hour: 20, per_day: 100 };

export type BotStatus = 'draft' | 'in_review' | 'published' | 'retired';
export interface Stamp { by: string; at: string }

export interface CustomBot extends BotDefinition {
  based_on: string;
  instructions: string;
  status: BotStatus;
  version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  submitted_by?: string;
  published_by?: string;
  review_note?: string;
}

export interface BotSettings { stopped: Stamp | null; per_hour: number; per_day: number; in_room: boolean; roles: RoleId[] }
export interface RegistryState { custom: CustomBot[]; settings: Record<string, Partial<BotSettings>>; all_stopped: Stamp | null }
export const emptyRegistry = (): RegistryState => ({ custom: [], settings: {}, all_stopped: null });

export interface BotView extends BotDefinition {
  origin: 'ready_made' | 'custom';
  status: BotStatus;
  version: number;
  preset_label: string;
  preset_plain: string;
  settings: BotSettings;
  /** True when a person may ask it right now (published, not stopped, all-bots switch not pressed). */
  usable: boolean;
  why_not: string | null;
  based_on?: string;
  instructions?: string;
  created_by?: string;
  submitted_by?: string;
  published_by?: string;
  review_note?: string;
}

export class BotRuleError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) { super(message); }
}

const oneLine = (v: unknown, label: string, [min, max]: readonly [number, number]) => {
  if (typeof v !== 'string') throw new BotRuleError(400, 'BOT_FIELD', `${label} is required.`);
  const t = v.trim();
  if (t.length < min || t.length > max || /[\r\n]/.test(t)) throw new BotRuleError(400, 'BOT_FIELD', `${label}: ${min} to ${max} characters, one line.`);
  return t;
};
const whole = (v: unknown, label: string, [min, max]: readonly [number, number], fallback: number) => {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new BotRuleError(400, 'BOT_LIMITS', `${label}: a whole number from ${min} to ${max}.`);
  return v;
};

export interface BotSpec {
  name: string; job: string; based_on: string; preset: BotPresetId; tasks: WorkTask[];
  instructions: string; per_hour: number; per_day: number; in_room: boolean; roles: RoleId[];
}

/** Checks a bot someone wants to build. Refuses anything that tells a bot to act on its own. */
export function validateBotSpec(raw: unknown): BotSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BotRuleError(400, 'BOT_INVALID', 'Send the bot as an object.');
  const b = raw as Record<string, unknown>;
  const allowed = new Set(['name', 'job', 'based_on', 'preset', 'tasks', 'instructions', 'per_hour', 'per_day', 'in_room', 'roles']);
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new BotRuleError(400, 'BOT_UNKNOWN_FIELD', `Unknown field "${k}".`);
  const name = oneLine(b.name, 'Name', LIMITS.name);
  const job = oneLine(b.job, 'What it is for', LIMITS.job);
  const base = botById(b.based_on);
  if (!base) throw new BotRuleError(400, 'BOT_BASE', 'Start from one of the ready-made bots.');
  const preset = (b.preset ?? 'read_only') as BotPresetId;
  if (!Object.prototype.hasOwnProperty.call(PRESETS, preset)) throw new BotRuleError(400, 'BOT_PRESET', 'Permission is Read only, Draft only or Needs approval. There is no level that acts on its own.');
  if (!Array.isArray(b.tasks) || !b.tasks.length) throw new BotRuleError(400, 'BOT_TASKS', 'Pick at least one task button.');
  const tasks = [...new Set(b.tasks)] as WorkTask[];
  for (const t of tasks) if (!base.tasks.includes(t)) throw new BotRuleError(400, 'BOT_TASKS', `"${String(t)}" is not something ${base.name} can do.`);
  const instructions = b.instructions === undefined ? '' : String(b.instructions).trim();
  if (instructions.length > LIMITS.instructions) throw new BotRuleError(400, 'BOT_FIELD', `Instructions: up to ${LIMITS.instructions} characters.`);
  if ([name, job, instructions].some((x) => AUTONOMY.test(x))) throw new BotRuleError(400, 'BOT_AUTONOMY', 'Bots cannot be told to send, pay, submit or decide on their own. A person approves every step.');
  if ([name, job, instructions].some((x) => wordingProblems(x).length)) throw new BotRuleError(400, 'BOT_WORDING', 'Use "lead", "indicator" or "pattern". Accusing wording is not allowed.');
  if (/claimtrace\s+assistant/i.test(name) || READY_MADE_BOTS.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new BotRuleError(409, 'BOT_NAME_TAKEN', 'That name belongs to a ready-made bot. Pick another.');
  const per_hour = whole(b.per_hour, 'Answers per hour', LIMITS.per_hour, CUSTOM_DEFAULTS.per_hour);
  const per_day = whole(b.per_day, 'Answers per day', LIMITS.per_day, CUSTOM_DEFAULTS.per_day);
  if (per_hour > per_day) throw new BotRuleError(400, 'BOT_LIMITS', 'Answers per hour cannot be more than answers per day.');
  const in_room = b.in_room === undefined ? false : b.in_room === true;
  const roles = (b.roles === undefined ? [...ALL_ROLES] : b.roles) as RoleId[];
  if (!Array.isArray(roles) || !roles.length || roles.some((r) => !ALL_ROLES.includes(r))) throw new BotRuleError(400, 'BOT_ROLES', 'Pick at least one role that may use this bot.');
  return { name, job, based_on: base.id, preset, tasks, instructions, per_hour, per_day, in_room, roles: [...new Set(roles)] };
}

/** Templates: the eight life and funeral starting points ClaimTrace already ships, plus each ready-made bot. */
const TEAM_TO_BOT = new Map(READY_MADE_BOTS.filter((b) => b.team_id).map((b) => [b.team_id!, b]));
export interface BotTemplate { key: string; title: string; group: 'Life' | 'Funeral' | 'Ready-made'; spec: BotSpec }
export const BOT_TEMPLATES: readonly BotTemplate[] = Object.freeze([
  ...TEMPLATES.map((t) => {
    const base = TEAM_TO_BOT.get(t.botId)!;
    return { key: t.id, title: t.name, group: t.product === 'life' ? 'Life' : 'Funeral', spec: { name: t.name, job: t.summary, based_on: base.id, preset: base.preset, tasks: [...base.tasks], instructions: t.notes.join('\n'), ...CUSTOM_DEFAULTS, in_room: false, roles: [...ALL_ROLES] } } as BotTemplate;
  }),
  ...READY_MADE_BOTS.filter((b) => b.id !== 'claimtrace-assistant').map((b) => ({ key: `base-${b.id}`, title: `Copy of ${b.name}`, group: 'Ready-made' as const, spec: { name: `My ${b.name}`.slice(0, 60), job: b.job, based_on: b.id, preset: b.preset, tasks: [...b.tasks], instructions: '', ...CUSTOM_DEFAULTS, in_room: false, roles: [...ALL_ROLES] } })),
]);

function settingsOf(state: RegistryState, bot: BotDefinition, custom?: CustomBot): BotSettings {
  const s = state.settings[bot.id] ?? {};
  const d = custom ? CUSTOM_DEFAULTS : READY_DEFAULTS;
  return {
    stopped: s.stopped ?? null,
    per_hour: s.per_hour ?? d.per_hour,
    per_day: s.per_day ?? d.per_day,
    in_room: s.in_room ?? (custom ? false : DEFAULT_ROOM_IDS.includes(bot.id)),
    roles: s.roles ?? [...ALL_ROLES],
  };
}

export function viewOf(state: RegistryState, id: string): BotView | null {
  const ready = botById(id);
  const custom = ready ? undefined : state.custom.find((c) => c.id === id);
  const def = ready ?? custom;
  if (!def) return null;
  const settings = settingsOf(state, def, custom);
  const status: BotStatus = custom ? custom.status : 'published';
  const why_not = state.all_stopped ? 'All bots are stopped.' : settings.stopped ? 'Stopped.' : status === 'published' ? null : status === 'retired' ? 'Retired.' : status === 'in_review' ? 'Waiting for review.' : 'Draft, not published.';
  const { based_on, instructions, created_by, submitted_by, published_by, review_note, version } = (custom ?? {}) as Partial<CustomBot>;
  const def2: BotDefinition = { id: def.id, name: def.name, job: def.job, preset: def.preset, playbook: def.playbook, rules: def.rules, tasks: [...def.tasks], ...(def.focus ? { focus: [...def.focus] } : {}), ...(def.special ? { special: def.special } : {}), ...(def.team_id ? { team_id: def.team_id } : {}) };
  return {
    ...def2, origin: custom ? 'custom' : 'ready_made', status, version: version ?? 1,
    preset_label: PRESETS[def.preset].label, preset_plain: PRESETS[def.preset].plain,
    settings, usable: why_not === null, why_not,
    ...(custom ? { based_on, instructions, created_by, submitted_by, published_by, review_note } : {}),
  };
}

export function listViews(state: RegistryState): BotView[] {
  return [...READY_MADE_BOTS.map((b) => b.id), ...state.custom.map((c) => c.id)].map((id) => viewOf(state, id)!).filter(Boolean);
}

/** Whether this person may ask this bot for this task now. Returns a refusal or null. */
export function refusal(view: BotView | null, role: RoleId, task: TaskId): { status: number; code: string; error: string } | null {
  if (!view) return { status: 404, code: 'UNKNOWN_BOT', error: 'No such bot in your organisation.' };
  if (!view.usable) return { status: 423, code: view.why_not === 'All bots are stopped.' ? 'ALL_BOTS_STOPPED' : view.settings.stopped ? 'BOT_STOPPED' : 'BOT_NOT_PUBLISHED', error: `${view.name}: ${view.why_not}` };
  if (!view.settings.roles.includes(role)) return { status: 403, code: 'BOT_ROLE', error: `Your role may not use ${view.name}.` };
  if (task !== 'ask' && !view.tasks.includes(task)) return { status: 400, code: 'BOT_TASK', error: `${view.name} does not do that task.` };
  return null;
}

export type BotAction =
  | { action: 'create'; spec: unknown }
  | { action: 'update'; bot_id: string; spec: unknown }
  | { action: 'submit' | 'publish' | 'retire' | 'stop' | 'start' | 'reopen'; bot_id: string; note?: string }
  | { action: 'send_back'; bot_id: string; note?: string }
  | { action: 'set_limits'; bot_id: string; limits: unknown }
  | { action: 'stop_all' | 'start_all' };

export interface Actor { id: string; role: RoleId }

const need = (roles: readonly RoleId[], actor: Actor, what: string) => {
  if (!roles.includes(actor.role)) throw new BotRuleError(403, 'ROLE_NOT_ALLOWED', `Your role cannot ${what}.`);
};

/** Applies one administrator action. Returns the new state and what to record in the audit log. */
export function applyBotAction(state: RegistryState, a: BotAction, actor: Actor, at: string, newId: () => string): { state: RegistryState; bot_id: string | null; summary: string } {
  const next: RegistryState = JSON.parse(JSON.stringify(state));
  const custom = (id: string) => {
    const c = next.custom.find((x) => x.id === id);
    if (!c) throw new BotRuleError(botById(id) ? 409 : 404, botById(id) ? 'READY_MADE' : 'UNKNOWN_BOT', botById(id) ? 'Ready-made bots cannot be edited. Copy one from a template instead.' : 'No such bot in your organisation.');
    return c;
  };
  // Only real bot ids reach here (each caller checks viewOf first); the guard makes that local, so a
  // key like "__proto__" can never select Object.prototype.
  const settings = (id: string) => {
    if (id === '__proto__' || id === 'constructor' || id === 'prototype' || !Object.hasOwn(next.settings, id) && !viewOf(next, id)) throw new BotRuleError(404, 'UNKNOWN_BOT', 'No such bot in your organisation.');
    return (next.settings[id] ??= {});
  };
  const fromSpec = (spec: BotSpec) => {
    const base = botById(spec.based_on)!;
    return { name: spec.name, job: spec.job, based_on: base.id, preset: spec.preset, tasks: spec.tasks, instructions: spec.instructions, playbook: base.playbook, rules: base.rules, ...(base.focus ? { focus: [...base.focus] } : {}), ...(base.special ? { special: base.special } : {}) };
  };
  const nameTaken = (name: string, except?: string) => next.custom.some((c) => c.id !== except && c.status !== 'retired' && c.name.toLowerCase() === name.toLowerCase());

  switch (a.action) {
    case 'create': {
      need(BUILD_ROLES, actor, 'build bots');
      const spec = validateBotSpec(a.spec);
      if (next.custom.filter((c) => c.status !== 'retired').length >= LIMITS.custom_bots) throw new BotRuleError(409, 'BOT_LIMIT', `Your organisation has ${LIMITS.custom_bots} bots. Retire one first.`);
      if (nameTaken(spec.name)) throw new BotRuleError(409, 'BOT_NAME_TAKEN', 'A bot with that name already exists.');
      const id = `bot-${newId()}`;
      next.custom.push({ id, ...fromSpec(spec), status: 'draft', version: 1, created_by: actor.id, created_at: at, updated_at: at });
      next.settings[id] = { per_hour: spec.per_hour, per_day: spec.per_day, in_room: spec.in_room, roles: spec.roles, stopped: null };
      return { state: next, bot_id: id, summary: `created draft "${spec.name}"` };
    }
    case 'update': {
      need(BUILD_ROLES, actor, 'change bots');
      const c = custom(a.bot_id);
      if (c.status !== 'draft') throw new BotRuleError(409, 'NOT_A_DRAFT', 'Only a draft can be changed. Reopen it as a draft first; it will need review again.');
      const spec = validateBotSpec(a.spec);
      if (nameTaken(spec.name, c.id)) throw new BotRuleError(409, 'BOT_NAME_TAKEN', 'A bot with that name already exists.');
      Object.assign(c, fromSpec(spec), { updated_at: at });
      Object.assign(settings(c.id), { per_hour: spec.per_hour, per_day: spec.per_day, in_room: spec.in_room, roles: spec.roles });
      return { state: next, bot_id: c.id, summary: 'changed draft' };
    }
    case 'submit': {
      need(BUILD_ROLES, actor, 'send bots for review');
      const c = custom(a.bot_id);
      if (c.status !== 'draft') throw new BotRuleError(409, 'NOT_A_DRAFT', 'Only a draft can be sent for review.');
      Object.assign(c, { status: 'in_review', submitted_by: actor.id, updated_at: at, review_note: undefined });
      return { state: next, bot_id: c.id, summary: 'sent for review' };
    }
    case 'publish': {
      need(REVIEW_ROLES, actor, 'publish bots');
      const c = custom(a.bot_id);
      if (c.status !== 'in_review') throw new BotRuleError(409, 'NOT_IN_REVIEW', 'Only a bot waiting for review can be published.');
      if (actor.id === c.created_by || actor.id === c.submitted_by) throw new BotRuleError(403, 'FOUR_EYES', 'A different person must review and publish this bot.');
      if (c.preset === 'needs_approval' && actor.role !== 'compliance_dpo') throw new BotRuleError(403, 'COMPLIANCE_REVIEW', 'A bot that may suggest a payment hold must be published by Compliance.');
      Object.assign(c, { status: 'published', published_by: actor.id, updated_at: at, review_note: a.note ? String(a.note).slice(0, 300) : undefined });
      return { state: next, bot_id: c.id, summary: `published version ${c.version}` };
    }
    case 'send_back': {
      need(REVIEW_ROLES, actor, 'review bots');
      const c = custom(a.bot_id);
      if (c.status !== 'in_review') throw new BotRuleError(409, 'NOT_IN_REVIEW', 'Only a bot waiting for review can be sent back.');
      Object.assign(c, { status: 'draft', updated_at: at, review_note: String(a.note ?? '').slice(0, 300) || 'Sent back for changes.' });
      return { state: next, bot_id: c.id, summary: 'sent back for changes' };
    }
    case 'reopen': {
      need(BUILD_ROLES, actor, 'change bots');
      const c = custom(a.bot_id);
      if (c.status !== 'published') throw new BotRuleError(409, 'NOT_PUBLISHED', 'Only a published bot can be reopened.');
      Object.assign(c, { status: 'draft', version: c.version + 1, updated_at: at, submitted_by: undefined, published_by: undefined });
      return { state: next, bot_id: c.id, summary: `reopened as draft version ${c.version}` };
    }
    case 'retire': {
      need(BUILD_ROLES, actor, 'retire bots');
      const c = custom(a.bot_id);
      if (c.status === 'retired') throw new BotRuleError(409, 'RETIRED', 'Already retired.');
      Object.assign(c, { status: 'retired', updated_at: at });
      return { state: next, bot_id: c.id, summary: 'retired (kept for the audit log)' };
    }
    case 'stop': {
      need(STOP_ROLES, actor, 'stop bots');
      if (!viewOf(next, a.bot_id)) throw new BotRuleError(404, 'UNKNOWN_BOT', 'No such bot in your organisation.');
      settings(a.bot_id).stopped = { by: actor.id, at };
      return { state: next, bot_id: a.bot_id, summary: 'stopped' };
    }
    case 'start': {
      need(BUILD_ROLES, actor, 'start bots again');
      if (!viewOf(next, a.bot_id)) throw new BotRuleError(404, 'UNKNOWN_BOT', 'No such bot in your organisation.');
      settings(a.bot_id).stopped = null;
      return { state: next, bot_id: a.bot_id, summary: 'started again' };
    }
    case 'set_limits': {
      need(BUILD_ROLES, actor, 'change bot limits');
      const v = viewOf(next, a.bot_id);
      if (!v) throw new BotRuleError(404, 'UNKNOWN_BOT', 'No such bot in your organisation.');
      const l = (a.limits ?? {}) as Record<string, unknown>;
      for (const k of Object.keys(l)) if (!['per_hour', 'per_day', 'in_room', 'roles'].includes(k)) throw new BotRuleError(400, 'BOT_UNKNOWN_FIELD', `Unknown limit "${k}".`);
      const per_hour = whole(l.per_hour, 'Answers per hour', LIMITS.per_hour, v.settings.per_hour);
      const per_day = whole(l.per_day, 'Answers per day', LIMITS.per_day, v.settings.per_day);
      if (per_hour > per_day) throw new BotRuleError(400, 'BOT_LIMITS', 'Answers per hour cannot be more than answers per day.');
      const roles = (l.roles ?? v.settings.roles) as RoleId[];
      if (!Array.isArray(roles) || !roles.length || roles.some((r) => !ALL_ROLES.includes(r))) throw new BotRuleError(400, 'BOT_ROLES', 'Pick at least one role that may use this bot.');
      const in_room = l.in_room === undefined ? v.settings.in_room : l.in_room === true;
      if (in_room && !v.settings.in_room && listViews(next).filter((x) => x.settings.in_room).length >= 8) throw new BotRuleError(409, 'ROOM_FULL', 'The group room holds up to 8 bots.');
      if (a.bot_id === 'claimtrace-assistant' && !in_room) throw new BotRuleError(409, 'ROOM_LEAD', 'The ClaimTrace Assistant leads the group room and stays in it.');
      const s = settings(a.bot_id);
      s.per_hour = per_hour; s.per_day = per_day; s.in_room = in_room; s.roles = [...new Set(roles)];
      return { state: next, bot_id: a.bot_id, summary: `limits: ${per_hour}/hour, ${per_day}/day, room ${in_room ? 'yes' : 'no'}, roles ${roles.length}` };
    }
    case 'stop_all': {
      need(STOP_ROLES, actor, 'stop bots');
      next.all_stopped = { by: actor.id, at };
      return { state: next, bot_id: null, summary: 'stopped all bots' };
    }
    case 'start_all': {
      need(BUILD_ROLES, actor, 'start bots again');
      next.all_stopped = null;
      return { state: next, bot_id: null, summary: 'started all bots again' };
    }
    default:
      throw new BotRuleError(400, 'BOT_ACTION', 'Unknown action.');
  }
}

/** Answers counted per bot: a rolling hour and the current day (UTC). */
export interface UsageState { day: string; per_day: Record<string, number>; recent: Record<string, number[]> }
export const emptyUsage = (): UsageState => ({ day: '', per_day: {}, recent: {} });

export function usageCheck(u: UsageState, view: BotView, nowMs: number): { status: number; code: string; error: string } | null {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const today = u.day === day ? (u.per_day[view.id] ?? 0) : 0;
  const hour = (u.recent[view.id] ?? []).filter((t) => nowMs - t < 3_600_000).length;
  if (today >= view.settings.per_day) return { status: 429, code: 'BOT_DAY_LIMIT', error: `${view.name} has reached its ${view.settings.per_day} answers for today.` };
  if (hour >= view.settings.per_hour) return { status: 429, code: 'BOT_HOUR_LIMIT', error: `${view.name} has reached its ${view.settings.per_hour} answers this hour. Try again later.` };
  return null;
}

export function countUsage(u: UsageState, botId: string, nowMs: number): UsageState {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const next: UsageState = u.day === day ? JSON.parse(JSON.stringify(u)) : { day, per_day: {}, recent: {} };
  next.per_day[botId] = (next.per_day[botId] ?? 0) + 1;
  next.recent[botId] = [...(next.recent[botId] ?? []).filter((t) => nowMs - t < 3_600_000), nowMs].slice(-200);
  return next;
}

export const isWorkTask = (t: unknown): t is WorkTask => (WORK_TASKS as readonly string[]).includes(String(t));
