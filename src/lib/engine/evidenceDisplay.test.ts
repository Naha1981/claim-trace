import test from 'node:test';
import assert from 'node:assert/strict';
import { displayEvidenceTag } from './evidenceDisplay.ts';

test('Verified Fact is never shown for a simulated source', () => {
  assert.equal(displayEvidenceTag('Verified Fact', 'SIMULATED ADAPTER (Deeds / Spatial Register)'), 'Sample record (simulated source), not verified');
  assert.equal(displayEvidenceTag('Verified Fact', 'Fictional funeral-claim document sample'), 'Sample record (simulated source), not verified');
  assert.equal(displayEvidenceTag('Verified Fact', 'Uploaded original'), 'Verified Fact');
  assert.equal(displayEvidenceTag('Documented Allegation', 'SIMULATED ADAPTER (DHA)'), 'Documented Allegation');
  assert.equal(displayEvidenceTag('Verified Fact', undefined), 'Verified Fact');
});
