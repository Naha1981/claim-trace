import test from 'node:test';
import assert from 'node:assert/strict';
import { evidenceLabel, googleMapsLinks, NO_IMAGERY_NOTE } from './externalLinks';

test('links use the coordinates given, per screen', () => {
  const a = googleMapsLinks(-26.19289, 28.03043);
  assert.equal(a.map, 'https://www.google.com/maps/search/?api=1&query=-26.19289,28.03043');
  assert.equal(a.streetView, 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-26.19289,28.03043');
  const b = googleMapsLinks(-26.1885859, 28.0425438);
  assert.match(b.map, /query=-26\.188586,28\.042544$/);
});
test('bad coordinates throw', () => {
  assert.throws(() => googleMapsLinks(NaN, 1));
  assert.throws(() => googleMapsLinks(91, 1));
});
test('honest no-imagery note does not claim anything about the address', () => {
  assert.match(NO_IMAGERY_NOTE, /coverage gap/);
  assert.doesNotMatch(NO_IMAGERY_NOTE, /verified fact/i);
});
test('Verified Fact only for live evidence', () => {
  assert.equal(evidenceLabel('live', 'live'), 'Verified Fact');
  assert.equal(evidenceLabel('live'), 'Verified Fact');
  assert.equal(evidenceLabel('simulated', 'simulated'), 'Simulated sample, not a verified fact');
  assert.equal(evidenceLabel('live', 'simulated'), 'Simulated sample, not a verified fact');
  assert.equal(evidenceLabel('unavailable'), 'Simulated sample, not a verified fact');
  assert.equal(evidenceLabel('nominatim', 'nominatim'), 'Open data record (OpenStreetMap), does not confirm residence');
});
