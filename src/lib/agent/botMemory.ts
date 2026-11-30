/**
 * Per-bot memory and teaching. Each specialist keeps its own short list of
 * notes the manager has taught it ("always list the missing document first").
 * Notes live in this browser only (localStorage), so nothing about a person is
 * stored on the server. They are sent with each chat as preferences about style
 * and checks. They cannot widen a bot's powers, and fictional data only.
 */

type StoreLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PREFIX = 'claimtrace-botmemory-v1:';
export const MAX_NOTES = 20;
export const MAX_NOTE_LEN = 300;
/** Same rule the chat server enforces: no emails, no 9+ digit numbers. */
export const REAL_ID_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b\d{9,}\b/i;

export interface BotNote { id: string; text: string; at: string }

export function loadNotes(agentId: string, storage?: StoreLike): BotNote[] {
  if (!agentId) return [];
  try {
    const v = JSON.parse((storage ?? window.localStorage).getItem(PREFIX + agentId) ?? '[]');
    return Array.isArray(v) ? v.filter((n) => n && typeof n.id === 'string' && typeof n.text === 'string').slice(-MAX_NOTES) : [];
  } catch { return []; }
}

function write(agentId: string, notes: BotNote[], storage?: StoreLike): void {
  try { (storage ?? window.localStorage).setItem(PREFIX + agentId, JSON.stringify(notes.slice(-MAX_NOTES))); } catch { /* blocked storage: the note is not kept, and the UI reloads from storage */ }
}

export function addNote(agentId: string, text: string, storage?: StoreLike, now = new Date()): BotNote {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!agentId) throw Error('PICK_A_BOT');
  if (t.length < 3) throw Error('NOTE_TOO_SHORT');
  if (t.length > MAX_NOTE_LEN) throw Error('NOTE_TOO_LONG');
  if (REAL_ID_PATTERN.test(t)) throw Error('NOTE_HAS_REAL_IDENTIFIER');
  const existing = loadNotes(agentId, storage);
  if (existing.some((n) => n.text.toLowerCase() === t.toLowerCase())) return existing.find((n) => n.text.toLowerCase() === t.toLowerCase())!;
  const note = { id: 'note_' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6), text: t, at: now.toISOString() };
  write(agentId, [...existing, note], storage);
  return note;
}

export function deleteNote(agentId: string, id: string, storage?: StoreLike): void {
  write(agentId, loadNotes(agentId, storage).filter((n) => n.id !== id), storage);
}

export function clearNotes(agentId: string, storage?: StoreLike): void {
  try { (storage ?? window.localStorage).removeItem(PREFIX + agentId); } catch { /* nothing to clear */ }
}

/** What goes to the server with each chat: the texts only. */
export function memoryPayload(agentId: string, storage?: StoreLike): string[] {
  return loadNotes(agentId, storage).map((n) => n.text);
}

export function noteErrorMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m === 'NOTE_TOO_SHORT') return 'Write a short instruction, at least 3 characters.';
  if (m === 'NOTE_TOO_LONG') return `Keep a note under ${MAX_NOTE_LEN} characters.`;
  if (m === 'NOTE_HAS_REAL_IDENTIFIER') return 'Do not put emails, phone numbers or ID or account numbers in a note. Use fictional labels like SYN-CASE-01.';
  if (m === 'PICK_A_BOT') return 'Pick a specialist first.';
  return 'The note could not be saved.';
}
