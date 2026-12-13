import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildBoardPdf, leadsCsv, notChecked, plainLead, BANNED_WORDS, PILOT_BANNER, SYNTHETIC_BANNER, type LabScanResult, type PdfLike } from '../lookbackReport';
import { buildSizedBook } from './patternLab';
import { collisionRulesForRows } from './collisionRules';
import { savingsFrom } from '../../components/lookback/SavingsPanel';

const NOW = new Date('2026-12-12T10:00:00Z');
function result(): LabScanResult {
  const book = buildSizedBook({ claims: 2000 });
  const network = collisionRulesForRows(book.rows, { now: NOW });
  return {
    synthetic: true, file_name: 'synthetic.csv', network,
    summary: { claims_scanned: network.claims, columns_used: 24, rules_run: 9, rules_skipped: 0, leads: network.leads.length, payment_holds: network.lane.hold_claims.length, in_lane: network.lane.in_lane, elapsed_ms: 900, columns_found: [], rows_read: 2000 },
    skipped: [{ rule: 'd', text: 'Rule d (shared bank account, phone or e-mail) skipped: no bank account, phone or e-mail column found.' }],
  };
}

test('each lead reads in plain English: what matched, innocent explanation, next check', () => {
  const r = result();
  assert.ok(r.network.leads.length >= 10);
  for (const l of r.network.leads) {
    const p = plainLead(l);
    assert.match(p.title, /^Rule [a-hjkl] \(/);
    assert.ok(p.what_matched.length > 20 && p.innocent.length > 20 && p.next_check.length > 20);
  }
});

test('CSV export: one row per lead, thresholds labelled illustrative, synthetic label', () => {
  const r = result();
  const csv = leadsCsv(r);
  const lines = csv.split('\n');
  assert.match(lines[0], /most likely innocent explanation,suggested next check/);
  assert.ok(lines.length >= r.network.leads.length + 1);
  assert.match(csv, /illustrative, not calibrated/);
  assert.match(csv, new RegExp(SYNTHETIC_BANNER));
});

test('what we did not check lists skipped rules and honest limits', () => {
  const items = notChecked(result());
  assert.match(items[0], /^Rule d .* skipped/);
  assert.ok(items.some((t) => /Other insurers/.test(t)));
  assert.ok(items.some((t) => /false cause of death/i.test(t)));
});

test('PDF holds the summary, every banner, leads and the not-checked list', () => {
  const texts: string[] = [];
  class FakePdf implements PdfLike {
    setFont() { return this; } setFontSize() { return this; } addPage() { return this; }
    splitTextToSize(t: string) { return [t]; }
    text(t: string) { texts.push(t); return this; }
    output(): Blob { return new Blob([texts.join('\n')]); }
  }
  buildBoardPdf(FakePdf as unknown as new () => PdfLike, result(), NOW);
  const all = texts.join('\n');
  for (const want of [SYNTHETIC_BANNER, PILOT_BANNER, 'Claims scanned', 'Payment holds', 'What we did NOT check', 'Most likely innocent explanation', 'Suggested next check', 'illustrative, not calibrated']) assert.ok(all.includes(want), want);
  assert.doesNotMatch(all, BANNED_WORDS);
});

test('results, exports and every six-month check screen avoid the banned words', () => {
  const r = result();
  assert.doesNotMatch(leadsCsv(r), BANNED_WORDS);
  assert.doesNotMatch(JSON.stringify(r.network.leads.map(plainLead)), BANNED_WORDS);
  assert.doesNotMatch(notChecked(r).join(' '), BANNED_WORDS);
  const dir = 'src/components/lookback';
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(src.replace(/BANNED_WORDS/g, ''), BANNED_WORDS, f);
  }
  assert.doesNotMatch(fs.readFileSync('src/components/LayoutShell.tsx', 'utf8'), /\bproof\b/i, 'shell footer');
});

test('every six-month check screen carries the synthetic label and the pilot banner', () => {
  const view = fs.readFileSync('src/components/lookback/SixMonthCheckView.tsx', 'utf8');
  assert.match(view, /SYNTHETIC_BANNER/);
  assert.match(view, /PILOT_BANNER/);
  assert.equal(PILOT_BANNER, 'Pilot on real claims starts after the data-sharing agreement and POPIA sign-off.');
  assert.equal(SYNTHETIC_BANNER, 'SYNTHETIC DATA, no real people');
});

test('savings calculator: nothing until all three inputs are given; just their product', () => {
  assert.equal(savingsFrom('', '', ''), null);
  assert.equal(savingsFrom('1000', '50', ''), null);
  assert.equal(savingsFrom('1000', '50', '120'), null);
  assert.deepEqual(savingsFrom('1 000', 'R50', '10%'), { checksAvoided: 100, monthly: 5000, yearly: 60000 });
  const src = fs.readFileSync('src/components/lookback/SavingsPanel.tsx', 'utf8');
  assert.match(src, /Your numbers, your assumptions/);
  assert.equal((src.match(/React\.useState\(''\)/g) ?? []).length, 3, 'no pre-filled values');
});
