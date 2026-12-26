// Funeral Parlour Cession Safeguard ("Lawrence's Rule", Prompt 2 NEW-P2-02):
// when the shared bank account is the cession account of the one funeral parlour
// named on every claim, rule d still fires as a lead (with an innocent note) but
// never recommends a payment hold for frequency alone. Without that pattern the
// hold behaviour is unchanged, and sibling rules (parlour area, duplicate invoice)
// are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runCollisionRules, type NetClaim, type NetParty } from './collisionRules';

const party = (kind: string, role: string, key: string, label: string): NetParty =>
  ({ kind, role, key, label, source: 'cession-test', local: false, confidence: 1 });

const claim = (ref: string, parties: NetParty[]): NetClaim => ({
  ref, policy: 'POL-' + ref, death: '2026-11-01', inception: '2025-01-01', registered: '2026-11-03',
  province: 'Gauteng', office: 'Johannesburg', link: null, parlour_informant: false, parties,
});

function book(withParlourOn: (i: number) => boolean): NetClaim[] {
  return Array.from({ length: 5 }, (_, i) => {
    const parties: NetParty[] = [
      party('person', 'deceased', `ID-CESS-${i}`, `Deceased ${i}`),
      party('person', 'claimant', `ID-CESS-C${i}`, `Claimant ${i}`),
      party('bank_account', 'payout_account', 'ACC-CED-1', 'Cession account'),
    ];
    if (withParlourOn(i)) parties.push(party('funeral_parlour', 'parlour', 'PARL-CED', 'Cession Parlour'));
    return claim(`CLM-CESS-00${i + 1}`, parties);
  });
}

const ruleDLead = (book_: NetClaim[]) => {
  const res = runCollisionRules(book_) as unknown as { leads: Array<any> };
  return res.leads.find((l) => l.rule === 'd' && l.subject_kind === 'bank_account');
};

test('cession pattern: lead fires, hold does not, innocent note explains why', () => {
  const lead = ruleDLead(book(() => true));
  assert.ok(lead, 'rule d lead expected');
  assert.notEqual(lead.hold, true, 'legitimate parlour cession must not hold payment for frequency alone');
  assert.match(String(lead.measure?.observed ?? ''), /cession account of the funeral parlour/);
  assert.equal(lead.hold_reason ?? null, null);
});

test('shared account without the parlour pattern still holds (behaviour preserved)', () => {
  const lead = ruleDLead(book(() => false));
  assert.ok(lead, 'rule d lead expected');
  assert.equal(lead.hold, true);
  assert.match(String(lead.hold_reason ?? ''), /Confirm the account holder before paying/);
});

test('same doctor everywhere too (parlour + doctor + account) is collusion-shaped: hold preserved', () => {
  const book = Array.from({ length: 5 }, (_, i) => claim(`CLM-CESS-D0${i + 1}`, [
    party('person', 'deceased', `ID-CESS-D${i}`, `Deceased ${i}`),
    party('person', 'claimant', `ID-CESS-DC${i}`, `Claimant ${i}`),
    party('funeral_parlour', 'parlour', 'PARL-CED', 'Cession Parlour'),
    party('doctor', 'certifier', 'DR-SAME', 'Dr Same'),
    party('bank_account', 'payout_account', 'ACC-CED-1', 'Cession account'),
  ]));
  const lead = ruleDLead(book);
  assert.ok(lead, 'rule d lead expected');
  assert.equal(lead.hold, true, 'shared doctor + parlour + account keeps the hold');
});

test('parlour on only some claims is not a cession pattern: hold preserved', () => {
  const lead = ruleDLead(book((i) => i < 3));
  assert.ok(lead, 'rule d lead expected');
  assert.equal(lead.hold, true);
});
