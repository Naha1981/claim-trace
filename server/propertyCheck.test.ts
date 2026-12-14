import test from 'node:test';
import assert from 'node:assert/strict';
import { buildingsWithin, decideProperty, propertyLine, type SourceAnswer } from './propertyCheck';
import { buildAddressReport, classifyAddressType } from './addressReport';

// The property check's rules: building found, no building (open land), or cannot tell. Synthetic points.
const AT = { lat: -26.2465, lng: 27.874 };
const off = (dx: number, dy: number) => ({ lat: AT.lat + dy / 110_540, lng: AT.lng + dx / (111_320 * Math.cos((AT.lat * Math.PI) / 180)) });
const osm = (buildings: SourceAnswer['buildings'], ran = true): SourceAnswer => ({ id: 'osm', label: 'OpenStreetMap', coverage: 'partial', ran, buildings, ...(ran ? {} : { gap: 'could not be reached' }) });
const file = (buildings: SourceAnswer['buildings'], ran = true): SourceAnswer => ({ id: 'open_buildings', label: 'Google Open Buildings v3', coverage: 'complete', ran, buildings, ...(ran ? {} : { gap: 'does not cover this area' }) });
const house = (dx: number, dy: number, area: number | null = 90, confidence: number | null = 0.9) => ({ ...off(dx, dy), area_m2: area, confidence });

test('a building inside the ring is "building found", with each source counted on its own (never a sum)', () => {
  const d = decideProperty({ precision: 'rooftop', point: AT, sources: [osm([house(3, 2)]), file([house(3, 2), house(20, 5)])], landuse: [] });
  assert.equal(d.outcome, 'building_found');
  assert.match(d.sentence, /^Within 25 m: 1 building in OpenStreetMap and 2 buildings in Google Open Buildings v3; /);
  assert.ok(d.nearest_m !== null && d.nearest_m < 5);
  assert.doesNotMatch(d.sentence, /3 buildings/, 'the same house in two sources is not counted twice');
});

test('no building inside the ring is "open land" only when a complete footprint source ran', () => {
  const d = decideProperty({ precision: 'rooftop', point: AT, sources: [osm([]), file([house(60, 0)])], landuse: ['grass'] });
  assert.equal(d.outcome, 'no_building');
  assert.match(d.sentence, /No building within 25 m .* OpenStreetMap marks this spot as grass\. Looks like open land: a person should look before paying\./);
});

test('OpenStreetMap alone finding nothing is "cannot tell", because its South African coverage is incomplete', () => {
  const d = decideProperty({ precision: 'rooftop', point: AT, sources: [osm([])], landuse: ['park'] });
  assert.equal(d.outcome, 'cannot_tell');
  assert.match(d.sentence, /does not map every building in South Africa/);
  assert.match(d.sentence, /That points to open land/);
  assert.match(d.sentence, /Load Google Open Buildings/);
});

test('a suburb-only or unfound address has no spot to look at: "cannot tell"', () => {
  assert.equal(decideProperty({ precision: 'suburb_only', point: AT, sources: [file([house(1, 1)])], landuse: [] }).outcome, 'cannot_tell');
  assert.match(decideProperty({ precision: 'not_resolved', point: null, sources: [], landuse: [] }).sentence, /could not be found/);
});

test('when no source answers, the gaps are named and it is a data gap, not a finding', () => {
  const d = decideProperty({ precision: 'rooftop', point: AT, sources: [osm([], false), file([], false)], landuse: [] });
  assert.equal(d.outcome, 'cannot_tell');
  assert.match(d.sentence, /OpenStreetMap: could not be reached; Google Open Buildings v3: does not cover this area\)\. This is a data gap, not a finding\./);
});

test('low-confidence detections are ignored; a large building whose edge reaches the ring counts', () => {
  assert.equal(buildingsWithin(AT, [file([house(5, 0, 90, 0.4)])], 25, 0.7).length, 0);
  // Centre 32 m away, 600 m2 (about 14 m half-width): the edge is inside 25 m.
  assert.equal(buildingsWithin(AT, [file([house(32, 0, 600, 0.9)])], 25, 0.7).length, 1);
  assert.equal(buildingsWithin(AT, [file([house(32, 0, 60, 0.9)])], 25, 0.7).length, 0);
});

test('a street-range point warns the building may be a neighbour\'s; the radius follows the setting', () => {
  const d = decideProperty({ precision: 'street_range', point: AT, sources: [file([house(30, 0)])], landuse: [], env: { CLAIMTRACE_PROPERTY_RADIUS_METRES: '40' } });
  assert.equal(d.radius_m, 40);
  assert.equal(d.outcome, 'building_found');
  assert.match(d.sentence, /may belong to a neighbour/);
});

test('report line "Building on the spot": nobody looked = Check; agent answer sets it; the person\'s look overrides', () => {
  assert.equal(propertyLine(null).severity, 'check');
  assert.equal(propertyLine({ outcome: 'building_found', sentence: 'x.', person: null }).severity, 'clear');
  assert.equal(propertyLine({ outcome: 'no_building', sentence: 'x.', person: null }).severity, 'high');
  const looked = propertyLine({ outcome: 'no_building', sentence: 'No building.', person: { decision: 'building_there', note: '', by: 'claims@synthetic-insurer-e.test', by_user_id: 'u', at: '2026-12-14T10:00:00.000Z' } });
  assert.equal(looked.severity, 'clear');
  assert.match(looked.sentence, /claims@synthetic-insurer-e\.test looked on 2026-12-14 10:00 UTC: there is a building at the address\. \(Agent: No building found: No building\.\)/);
  const r = buildAddressReport({ precision: 'rooftop', address_type: classifyAddressType('3 koma road jabavu'), seen_on: [], point: AT, parlour: null, documents: [], conclusion: null, property: { outcome: 'no_building', sentence: 'x.', person: null } });
  assert.equal(r.lines[3].key, 'property');
  assert.equal(r.overall, 'high');
  for (const l of [propertyLine(null), looked]) assert.doesNotMatch(l.sentence, /verif|fraud|proof|proven/i);
});
