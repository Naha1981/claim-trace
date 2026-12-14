// Chat-driven property look: the AI room proposes the address look when asked to go and look at an
// address, and stays out of ordinary claim questions. Synthetic addresses and claim numbers.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { detectPropertyLook, extractAddress, GOOGLE_NOTE, PROPERTY_LOOK_STEPS } from '../../src/lib/agent/propertyIntent';

describe('property look intent', () => {
  it('"go to Google Earth and confirm address … property or open space" gives the address and notes Google', () => {
    const i = detectPropertyLook('Go to Google Earth and confirm address 123 Vilakazi Street, Orlando West, Soweto and confirm there is an actual property or its an open space');
    assert.ok(i);
    assert.equal(i.address, '123 Vilakazi Street, Orlando West, Soweto');
    assert.equal(i.claimRef, '');
    assert.equal(i.mentionsGoogle, true);
    assert.equal(i.summary, 'Look at 123 Vilakazi Street, Orlando West, Soweto: is there a building, or open land?');
  });

  it('stops the address at a question mark and keeps short street words', () => {
    const i = detectPropertyLook('go to google earth and confirm address 14 Mabaso St, Soweto, is there a building?');
    assert.equal(i?.address, '14 Mabaso St, Soweto');
  });

  it('picks up a claim number and keeps it out of the address', () => {
    const i = detectPropertyLook('Check if there is a house at 27 Khumalo Street, Dobsonville for claim SYN-CLM-E23');
    assert.deepEqual([i?.address, i?.claimRef, i?.mentionsGoogle], ['27 Khumalo Street, Dobsonville', 'SYN-CLM-E23', false]);
  });

  it('takes a quoted address as written (stands and plots without a street)', () => {
    assert.equal(detectPropertyLook('Is "Plot 9, Vlakfontein" an open plot or is there a structure?')?.address, 'Plot 9, Vlakfontein');
    assert.equal(extractAddress('look at “Erf 1204, Kagiso”'), 'Erf 1204, Kagiso');
    assert.equal(detectPropertyLook('Check the stand at 55 Moloto Street, Mamelodi: is it vacant land?')?.address, '55 Moloto Street, Mamelodi');
  });

  it('proposes nothing for ordinary claim questions', () => {
    for (const q of ['Summarise the claim for SYN-CLM-001', 'Fetch the claims register from the portal', 'What is the property damage on claim 4?', 'Is there a building society payment on this claim?', '']) {
      assert.equal(detectPropertyLook(q), null, q);
    }
  });

  it('lists the steps a person approves, with the ring size, and says why the Google Earth site is not driven', () => {
    const steps = PROPERTY_LOOK_STEPS(40);
    assert.ok(steps.length >= 3);
    assert.ok(steps.some((s) => s.includes('40 m')), 'the ring size is shown');
    assert.match(GOOGLE_NOTE, /OpenStreetMap/);
    assert.match(GOOGLE_NOTE, /terms do not allow a robot/);
    for (const s of [...steps, GOOGLE_NOTE]) assert.doesNotMatch(s, /verif|fraud|proof|proven/i);
  });
});
