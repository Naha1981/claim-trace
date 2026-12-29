import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessConsentLocation,
  distanceBetweenPointsMeters,
  type ConsentLocationPoint,
} from './consentLocation';

const point = (latitude: number, longitude: number, accuracy_m = 8): ConsentLocationPoint =>
  ({ latitude, longitude, accuracy_m });

test('distance uses WGS84 haversine metres', () => {
  const distance = distanceBetweenPointsMeters(
    { latitude: -26.2041, longitude: 28.0473 },
    { latitude: -26.2141, longitude: 28.0473 },
  );
  assert.ok(distance > 1_100 && distance < 1_120);
});

test('nearby outdoor capture is consistent within GPS uncertainty', () => {
  const result = assessConsentLocation({
    reference: point(-26.2041, 28.0473, 10),
    capture: point(-26.2043, 28.0474, 12),
  });
  assert.equal(result.status, 'consistent');
  assert.ok((result.distance_m ?? Infinity) < 100);
});

test('materially distant capture is a discrepancy, not a fraud finding', () => {
  const result = assessConsentLocation({
    reference: point(-26.2041, 28.0473, 8),
    capture: point(-26.2670, 28.0780, 9),
  });
  assert.equal(result.status, 'discrepancy');
  assert.ok((result.distance_m ?? 0) > 500);
  assert.match(result.reason, /declared-address/i);
});

test('the uncertainty band remains inconclusive', () => {
  const result = assessConsentLocation({
    reference: point(-26.2041, 28.0473, 10),
    capture: point(-26.2060, 28.0473, 10),
  });
  assert.equal(result.status, 'inconclusive');
  assert.ok((result.distance_m ?? 0) > 100);
  assert.ok((result.distance_m ?? Infinity) < 500);
});

test('coarse GPS, missing reference and invalid coordinates never become a match', () => {
  assert.equal(assessConsentLocation({
    reference: point(-26.2041, 28.0473, 10),
    capture: point(-26.2041, 28.0473, 300),
  }).status, 'inconclusive');
  assert.equal(assessConsentLocation({
    reference: null,
    capture: point(-26.2041, 28.0473),
  }).status, 'inconclusive');
  assert.equal(assessConsentLocation({
    reference: point(200, 28, 5),
    capture: point(-26.2041, 28.0473),
  }).status, 'inconclusive');
  assert.equal(assessConsentLocation({
    reference: point(-26.2041, 28.0473, 10),
    capture: { latitude: -26.2041, longitude: 28.0473, accuracy_m: null },
  }).status, 'inconclusive');
});
