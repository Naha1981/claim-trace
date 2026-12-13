// ClaimTrace Assistant scheduled tasks (Phase E, owner rule 6: scheduled tasks give drafts only).
//
// A schedule repeats one of the six task buttons on chosen sample cases, daily or weekly.
// What a schedule CAN do: ask this insurer's Assistant copy, and leave cards in "Needs your OK".
// What a schedule can NEVER do (each one has a test):
//  - approve, send, pay, hold, contact or change anything: every card it makes waits for a person;
//  - open a website (no register lookups; the service refuses a schedule as the actor);
//  - carry any extra instruction: only four fields are accepted, anything else is refused,
//    both when the schedule is made and again every time it runs (in case the file was edited).
import { isTask, type TaskId } from './backend';
import type { RoleId } from '../../src/lib/engine/types';

export const SCHEDULE_TASKS: readonly TaskId[] = Object.freeze(['check_claim', 'find_connections', 'verify_professional', 'review_document', 'draft_letter', 'explain_lead']);
export const SCHEDULE_LIMITS = Object.freeze({ perInsurer: 20, casesPerSchedule: 10 });
const INPUT_KEYS = new Set(['task', 'case_ids', 'cadence', 'bot_id']);
const STORED_KEYS = new Set(['schedule_id', 'task', 'case_ids', 'cadence', 'bot_id', 'created_by', 'created_role', 'created_at', 'paused', 'last_run_at', 'next_run_at', 'output']);
const CASE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const BOT_RE = /^[a-z0-9-]{2,64}$/;
const ID_RE = /^sch_[a-f0-9]{12}$/;

export type Cadence = 'daily' | 'weekly';
export interface Schedule {
  schedule_id: string;
  task: TaskId;
  case_ids: string[];
  cadence: Cadence;
  bot_id: string;
  created_by: string;
  created_role: RoleId;
  created_at: string;
  paused: boolean;
  last_run_at: string | null;
  next_run_at: string;
  /** Fixed. A schedule only ever produces drafts and check cards for a person. */
  output: 'drafts_only';
}

export type ScheduleCheck = { ok: true } | { ok: false; code: string; error: string };

const no = (code: string, error: string): ScheduleCheck => ({ ok: false, code, error });

/** Checks what a person typed when making a schedule. Unknown fields are refused, not ignored. */
export function checkScheduleInput(body: unknown): ScheduleCheck {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return no('BAD_SCHEDULE', 'Choose a task, cases and how often.');
  const extra = Object.keys(body).filter((k) => !INPUT_KEYS.has(k));
  if (extra.length) return no('SCHEDULE_FIELD_NOT_ALLOWED', 'A schedule only takes a task, cases, how often and a bot. It cannot be told to send, pay, approve or open websites.');
  const b = body as Record<string, unknown>;
  if (!isTask(b.task) || !SCHEDULE_TASKS.includes(b.task)) return no('SCHEDULE_TASK_NOT_ALLOWED', 'Pick one of the six task buttons.');
  if (!Array.isArray(b.case_ids) || b.case_ids.length < 1 || b.case_ids.length > SCHEDULE_LIMITS.casesPerSchedule || !b.case_ids.every((c) => typeof c === 'string' && CASE_RE.test(c))) {
    return no('BAD_CASES', `Pick 1 to ${SCHEDULE_LIMITS.casesPerSchedule} sample cases.`);
  }
  if (b.cadence !== 'daily' && b.cadence !== 'weekly') return no('BAD_CADENCE', 'Choose daily or weekly.');
  if (b.bot_id !== undefined && (typeof b.bot_id !== 'string' || !BOT_RE.test(b.bot_id))) return no('BAD_BOT', 'Pick a bot.');
  return { ok: true };
}

/** Checks a stored schedule again just before it runs (the file could have been edited by hand). */
export function checkStoredSchedule(s: unknown): ScheduleCheck {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return no('BAD_SCHEDULE', 'Not a schedule.');
  const extra = Object.keys(s).filter((k) => !STORED_KEYS.has(k));
  if (extra.length) return no('SCHEDULE_FIELD_NOT_ALLOWED', 'This schedule has extra instructions and was not run.');
  const v = s as Partial<Schedule>;
  if (!ID_RE.test(String(v.schedule_id))) return no('BAD_SCHEDULE', 'Not a schedule.');
  if (v.output !== 'drafts_only') return no('SCHEDULE_OUTPUT_NOT_ALLOWED', 'A schedule may only make drafts.');
  return checkScheduleInput({ task: v.task, case_ids: v.case_ids, cadence: v.cadence, bot_id: v.bot_id });
}

export function nextRun(from: Date, cadence: Cadence): string {
  return new Date(from.getTime() + (cadence === 'daily' ? 1 : 7) * 24 * 60 * 60_000).toISOString();
}

export function isDue(s: Schedule, now: Date): boolean {
  return !s.paused && Date.parse(s.next_run_at) <= now.getTime();
}

/** The actor id a schedule uses when it asks. Approvals and lookups refuse this id. */
export const scheduleActorId = (id: string) => `schedule:${id}`;
export const isScheduleActor = (id: unknown) => typeof id === 'string' && id.startsWith('schedule:');
