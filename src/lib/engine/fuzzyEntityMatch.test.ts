import test from 'node:test';
import assert from 'node:assert/strict';
import {
  damerauLevenshtein,
  findFuzzyCrossClaimLeads,
  jaroWinkler,
  normaliseAddressForFuzzy,
  normaliseProviderStem,
} from './fuzzyEntityMatch';

test('damerauLevenshtein and jaroWinkler handle transpositions and typos accurately', () => {
  assert.equal(damerauLevenshtein('ubuntu', 'ubunto'), 1);
  assert.equal(damerauLevenshtein('ndlovu', 'ndolvu'), 1, 'single adjacent transposition costs 1');
  assert.ok(jaroWinkler('ubuntu', 'ubunto') > 0.9);
  assert.equal(jaroWinkler('', 'ubuntu'), 0);
});

test('normaliseProviderStem strips parlour/legal suffixes and sorts tokens', () => {
  const a = normaliseProviderStem('Ubuntu Funeral Services (Pty) Ltd');
  const b = normaliseProviderStem('Ubunto Funeral Parlour CC');
  assert.equal(a.stemSorted, 'ubuntu');
  assert.equal(b.stemSorted, 'ubunto');
});

test('findFuzzyCrossClaimLeads catches near-matched funeral parlours, doctors and SA township addresses while skipping exact matches and conflicting street numbers', () => {
  const records = [
    {
      claim_ref: 'CLM-F1',
      funeral_parlour: 'Kgosietsile Memorial Funeral Services CC',
      doctor: 'Dr T. Mokoena Medical Practice',
      addresses: ['Stand 412 Zone 3 Diepkloof Soweto 1862', '12 Vilakazi St Orlando West 1804'],
      person_names: [{ role: 'deceased', name: 'Sibusiso Ndlovu' }],
    },
    {
      claim_ref: 'CLM-F2',
      funeral_parlour: 'Kgosietsele Funeral Parlour (Pty) Ltd', // 1-char typo + suffix variant
      doctor: 'Dr T Mokoena', // exact stem match ("mokoena t") -> skipped so exact rules own it
      addresses: ['Erf 412 Zn 3 Diepkloof Soweto 1862', '14 Vilakazi Street Orlando West 1804'],
      person_names: [{ role: 'deceased', name: 'Sibusiso Ndolvu' }], // transposed 'lo' -> 'ol'
    },
    {
      claim_ref: 'CLM-F3',
      funeral_parlour: 'Kgosietsile Memorial Funeral Services CC', // exact match with CLM-F1 -> skipped
      doctor: 'Dr T. Mokoane Practice', // near-match with Mokoena
      addresses: ['99 Church Street Pretoria 0002'],
      person_names: [{ role: 'deceased', name: 'Zanele Khumalo' }],
    },
  ];

  const leads = findFuzzyCrossClaimLeads(records, { targetClaimRef: 'CLM-F1' });

  // 1. Parlour near-match between CLM-F1 and CLM-F2 caught; exact match CLM-F1/CLM-F3 skipped
  const parlourLeads = leads.filter((l) => l.entity_kind === 'funeral_parlour');
  assert.equal(parlourLeads.length, 1);
  assert.deepEqual(parlourLeads[0].claim_refs, ['CLM-F1', 'CLM-F2']);

  // 2. Doctor near-match Mokoena vs Mokoane caught
  const doctorLeads = leads.filter((l) => l.entity_kind === 'doctor');
  assert.equal(doctorLeads.length, 1);
  assert.deepEqual(doctorLeads[0].claim_refs, ['CLM-F1', 'CLM-F3']);

  // 3. SA address near-match Stand 412 vs Erf 412 caught, while 12 Vilakazi St vs 14 Vilakazi St is NOT paired
  const addrLeads = leads.filter((l) => l.entity_kind === 'address');
  assert.equal(addrLeads.length, 1);
  assert.match(addrLeads[0].value_a, /412/);
  assert.doesNotMatch(addrLeads[0].value_b, /14 Vilakazi/);

  // 4. Person-name transposition lead carries explicit non-merging guardrail
  const personLeads = leads.filter((l) => l.entity_kind === 'person_name');
  assert.equal(personLeads.length, 1);
  assert.match(personLeads[0].why_flagged, /never merges two people/i);
  assert.match(personLeads[0].next_human_step, /13-digit SA ID/i);

  // Verify normaliseAddressForFuzzy expands SA abbreviations
  const norm = normaliseAddressForFuzzy('Erf 412 Zn 3 Ext 2 JHB');
  assert.ok(norm.sorted.includes('stand'));
  assert.ok(norm.sorted.includes('zone'));
  assert.ok(norm.sorted.includes('extension'));
  assert.ok(norm.sorted.includes('johannesburg'));
});
