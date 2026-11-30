import test from 'node:test';
import assert from 'node:assert/strict';
import { addNote, loadNotes, deleteNote, memoryPayload, MAX_NOTES, clearNotes } from './botMemory.ts';

function mem() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }

test('each bot keeps its own notes', () => {
  const s = mem();
  addNote('a1', 'Always list the missing document first.', s);
  addNote('b2', 'Use plain Zulu-friendly wording.', s);
  assert.deepEqual(memoryPayload('a1', s), ['Always list the missing document first.']);
  assert.deepEqual(memoryPayload('b2', s), ['Use plain Zulu-friendly wording.']);
  assert.deepEqual(memoryPayload('c3', s), []);
});

test('duplicates are not stacked, delete and clear work, cap holds', () => {
  const s = mem();
  const n = addNote('a1', 'Keep answers under five lines', s);
  assert.equal(addNote('a1', 'keep answers under five lines', s).id, n.id);
  assert.equal(loadNotes('a1', s).length, 1);
  deleteNote('a1', n.id, s);
  assert.equal(loadNotes('a1', s).length, 0);
  for (let i = 0; i < MAX_NOTES + 5; i++) addNote('a1', 'note number ' + i, s);
  assert.equal(loadNotes('a1', s).length, MAX_NOTES);
  clearNotes('a1', s);
  assert.equal(loadNotes('a1', s).length, 0);
});

test('real identifiers, empty and oversized notes are refused', () => {
  const s = mem();
  assert.throws(() => addNote('a1', 'Call me on 0821234567', s), /NOTE_HAS_REAL_IDENTIFIER/);
  assert.throws(() => addNote('a1', 'mail bob@example.com', s), /NOTE_HAS_REAL_IDENTIFIER/);
  assert.throws(() => addNote('a1', ' ', s), /NOTE_TOO_SHORT/);
  assert.throws(() => addNote('a1', 'x'.repeat(301), s), /NOTE_TOO_LONG/);
  assert.throws(() => addNote('', 'valid note here', s), /PICK_A_BOT/);
  assert.equal(loadNotes('a1', s).length, 0);
});

test('corrupt storage does not throw', () => {
  assert.deepEqual(loadNotes('a1', { getItem: () => '{bad', setItem: () => {}, removeItem: () => {} }), []);
});
