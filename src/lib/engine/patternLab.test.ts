import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildBlindBook, buildSizedBook, buildStoryBook, scoreBook, soloChecks, labId, PATTERN_KINDS, LOOKALIKE_KINDS } from './patternLab';
import { collisionRulesForRows } from './collisionRules';

const NOW = new Date('2026-12-12T10:00:00Z');

test('five blind-test seeds: every planted pattern found, no look-alike flagged, no stray leads', () => {
  for (const seed of [11, 222, 3_333, 44_444, 555_555]) {
    const book = buildBlindBook({ seed });
    assert.equal(book.rows.length, 20_000);
    const r = collisionRulesForRows(book.rows, { now: NOW });
    const s = scoreBook(r, book);
    assert.ok(s.planted >= 4, `seed ${seed} plants at least four patterns`);
    assert.equal(s.found, s.planted, `seed ${seed}: missed ${s.patterns.filter((p) => !p.found).map((p) => p.kind).join(', ')}`);
    assert.equal(s.lookalikes_flagged, 0, `seed ${seed}: flagged ${s.lookalike_results.filter((l) => l.flagged).map((l) => l.kind).join(', ')}`);
    assert.equal(s.other_leads, 0, `seed ${seed}`);
    for (const p of s.patterns) assert.equal(p.found_by, p.rule, `${p.kind} found by its own rule`);
  }
});

test('one seed always gives the same book; different seeds plant different sets', () => {
  const a = buildBlindBook({ seed: 9, claims: 2000 });
  const b = buildBlindBook({ seed: 9, claims: 2000 });
  assert.deepEqual(a.rows, b.rows);
  assert.deepEqual(a.planted, b.planted);
  const kinds = new Set([1, 2, 3, 4, 5, 6].map((seed) => buildBlindBook({ seed, claims: 2000 }).planted.map((p) => p.kind).sort().join(',')));
  assert.ok(kinds.size > 1);
});

test('nothing on a planted claim gives it away: shuffled, renumbered, ordinary provider names', () => {
  const book = buildBlindBook({ seed: 31, claims: 3000 });
  const csv = JSON.stringify(book.rows);
  assert.doesNotMatch(csv, /ring|planted|hidden|fake|TMP-/i);
  const refs = book.planted.flatMap((p) => p.refs);
  const positions = refs.map((r) => book.rows.findIndex((x) => x.claim_ref === r));
  assert.ok(Math.min(...positions) < book.rows.length / 2, 'planted claims are spread through the file');
});

test('every pattern can be planted on its own and is found by its rule', () => {
  for (const kind of PATTERN_KINDS) {
    const book = buildSizedBook({ claims: 3000, patterns: [kind] });
    const s = scoreBook(collisionRulesForRows(book.rows, { now: NOW }), book);
    assert.equal(s.found, 1, kind);
    assert.equal(s.lookalikes_flagged, 0, kind);
    assert.equal(s.lookalikes, LOOKALIKE_KINDS.length);
  }
});

test('the story case: four claims, each fine alone, one held lead when checked together', () => {
  const book = buildStoryBook();
  const r = collisionRulesForRows(book.rows, { now: NOW });
  for (const row of book.story.rows) assert.ok(soloChecks(row).every((c) => c.ok), row.claim_ref);
  const touching = r.leads.filter((l) => l.claim_refs.some((x) => book.story.refs.includes(x)));
  assert.equal(touching.length, 1);
  assert.equal(touching[0].rule, 'd');
  assert.equal(touching[0].hold, true);
});

test('fictional ID numbers are unique and pass the check digit', () => {
  const ids = new Set<string>();
  for (let n = 1; n < 50_000; n++) ids.add(labId(n, 40));
  assert.equal(ids.size, 49_999);
  const luhn = (s: string) => { let sum = 0; for (let i = 0; i < 13; i++) { let d = Number(s[12 - i]); if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } sum += d; } return sum % 10 === 0; };
  assert.ok([...ids].slice(0, 500).every(luhn));
});

test('the synthetic data is labelled and uses no real-looking personal data markers', () => {
  const src = fs.readFileSync('src/lib/engine/patternLab.ts', 'utf8');
  assert.match(src, /SYNTHETIC DATA, no real people/);
  const book = buildSizedBook({ claims: 500 });
  assert.ok(book.rows.every((r) => /^SYN-C-/.test(r.claim_ref) && /SYN|AG-SYN/.test(`${r.doctor}${r.funeral_parlour}${r.agent}`)));
});
