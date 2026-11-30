import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMPLATES, templatesFor, addTemplateToTeam } from './marketplaceTemplates.ts';
import { loadNotes, MAX_NOTE_LEN, MAX_NOTES, REAL_ID_PATTERN } from './botMemory.ts';

function mem() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; }
const team = JSON.parse(readFileSync(new URL('../../../server/insuranceTeam.json', import.meta.url), 'utf8')) as { id: string; name: string }[];

test('both products are covered and ids are unique', () => {
  assert.ok(templatesFor('life').length >= 3 && templatesFor('funeral').length >= 3);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
});

test('every template points at a real specialist with the right name', () => {
  for (const t of TEMPLATES) { const b = team.find((x) => x.id === t.botId); assert.ok(b, t.id); assert.equal(b!.name, t.botName); }
});

test('every note passes the same rules as a typed note, and no template claims a verdict or a legal number', () => {
  for (const t of TEMPLATES) {
    assert.ok(t.notes.length >= 2 && t.notes.length <= 4, t.id);
    for (const n of t.notes) {
      assert.ok(n.length >= 3 && n.length <= MAX_NOTE_LEN, `${t.id}: ${n.length}`);
      assert.ok(!REAL_ID_PATTERN.test(n), t.id);
      assert.ok(!/\b\d+\s*(days|months)\s+(waiting|period)/i.test(n), t.id);
    }
    assert.ok(/SYN-/.test(t.sampleQuestion), t.id + ' sample must be fictional');
  }
});

test('adding copies the notes into that bot only, and adding twice does not duplicate', () => {
  const s = mem();
  const a = addTemplateToTeam('funeral-parlour-pattern', s);
  assert.equal(a.added, 3); assert.equal(a.alreadyThere, 0);
  assert.equal(loadNotes(a.botId, s).length, 3);
  assert.equal(loadNotes('3197c01d-4023-4444-9cd7-89db2c0a4d65', s).length, 0);
  const b = addTemplateToTeam('funeral-parlour-pattern', s);
  assert.equal(b.added, 0); assert.equal(b.alreadyThere, 3); assert.equal(loadNotes(a.botId, s).length, 3);
});

test('two templates on one bot add up and stay inside the notes limit', () => {
  const s = mem();
  for (const t of TEMPLATES.filter((x) => x.botId === '857f1d50-8f48-429a-8101-11178fb93bc0')) addTemplateToTeam(t.id, s);
  const n = loadNotes('857f1d50-8f48-429a-8101-11178fb93bc0', s).length;
  assert.ok(n > 3 && n <= MAX_NOTES, String(n));
});

test('unknown template is refused', () => { assert.throws(() => addTemplateToTeam('nope', mem()), /UNKNOWN_TEMPLATE/); });
