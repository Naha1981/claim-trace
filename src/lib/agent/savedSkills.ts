/**
 * Reusable skills: when the same task is asked twice, offer to save it as a
 * skill (name + the exact steps), list saved skills, and rerun one with a
 * click. Stored in this browser only. A skill is a recipe of steps; running it
 * replays those steps through the same room, so the same specialists get the
 * same question again. Nothing is sent anywhere by saving.
 */

type StoreLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const SKILLS_KEY = 'claimtrace-saved-skills-v1';
const HISTORY_KEY = 'claimtrace-task-history-v1';
export const MAX_SKILLS = 30;
export const MAX_HISTORY = 50;

export interface SavedSkill {
  id: string;
  name: string;
  key: string;
  agents: string[];
  question: string;
  createdAt: string;
  runs: number;
}

const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'please', 'can', 'you', 'me', 'my', 'is', 'are', 'in', 'on', 'it', 'this', 'that', 'with', 'do', 'what', 'should', 'we', 'i']);

/** Same task = same key: case, punctuation, word order and filler words do not matter. */
export function intentKey(text: string): string {
  const toks = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));
  return Array.from(new Set(toks)).sort().join(' ');
}

function read<T>(key: string, storage?: StoreLike): T[] {
  try {
    const s = storage ?? window.localStorage;
    const v = JSON.parse(s.getItem(key) ?? '[]');
    return Array.isArray(v) ? (v as T[]) : [];
  } catch { return []; }
}
function write(key: string, v: unknown, storage?: StoreLike): void {
  try { (storage ?? window.localStorage).setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked: skills simply do not persist */ }
}

export function loadSkills(storage?: StoreLike): SavedSkill[] {
  return read<SavedSkill>(SKILLS_KEY, storage).filter((s) => s && typeof s.id === 'string' && typeof s.question === 'string' && Array.isArray(s.agents));
}

/** Remember this task. True when the same task was already asked before (second time = suggest saving). */
export function recordTask(question: string, agents: string[], storage?: StoreLike): boolean {
  const key = intentKey(question) + '|' + [...agents].sort().join(',');
  if (intentKey(question).split(' ').filter(Boolean).length < 2) return false;
  const hist = read<string>(HISTORY_KEY, storage);
  const repeat = hist.includes(key);
  write(HISTORY_KEY, [...hist, key].slice(-MAX_HISTORY), storage);
  return repeat;
}

export function findSkill(question: string, agents: string[], storage?: StoreLike): SavedSkill | undefined {
  const k = intentKey(question);
  const a = [...agents].sort().join(',');
  return loadSkills(storage).find((s) => s.key === k && [...s.agents].sort().join(',') === a);
}

export function defaultSkillName(question: string): string {
  const words = question.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ');
  return words.length > 48 ? words.slice(0, 48) : words;
}

export function saveSkill(name: string, question: string, agents: string[], storage?: StoreLike, now = new Date()): SavedSkill {
  const nm = name.trim();
  if (!nm) throw Error('SKILL_NAME_REQUIRED');
  if (!agents.length) throw Error('SKILL_NEEDS_AGENTS');
  const existing = findSkill(question, agents, storage);
  if (existing) return existing;
  const skill: SavedSkill = { id: 'skill_' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6), name: nm.slice(0, 60), key: intentKey(question), agents: [...agents], question, createdAt: now.toISOString(), runs: 0 };
  write(SKILLS_KEY, [...loadSkills(storage), skill].slice(-MAX_SKILLS), storage);
  return skill;
}

export function markRun(id: string, storage?: StoreLike): void {
  write(SKILLS_KEY, loadSkills(storage).map((s) => (s.id === id ? { ...s, runs: s.runs + 1 } : s)), storage);
}

export function deleteSkill(id: string, storage?: StoreLike): void {
  write(SKILLS_KEY, loadSkills(storage).filter((s) => s.id !== id), storage);
}

/** The exact steps a skill replays, in plain words. */
export function skillSteps(s: Pick<SavedSkill, 'agents' | 'question'>): string[] {
  return [`Send this question to the room: "${s.question}"`, ...s.agents.map((a, i) => `${i + 2}. ${a} replies in turn`), 'Show every reply. Nothing is sent outside this page.'];
}
