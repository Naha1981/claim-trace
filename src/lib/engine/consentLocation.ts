/**
 * Consent-location corroboration.
 *
 * This deliberately evaluates only distance and reported GPS uncertainty. It does not
 * authenticate a handset, prove who held it, prove occupancy/ownership, or establish
 * informed consent. Callers must label coordinates as device-reported unless an
 * independent attestation mechanism is actually present.
 */

export interface ConsentLocationPoint {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
}

export type ConsentLocationStatus = 'consistent' | 'discrepancy' | 'inconclusive';

export interface ConsentLocationAssessment {
  status: ConsentLocationStatus;
  distance_m: number | null;
  match_radius_m: number | null;
  discrepancy_radius_m: number | null;
  reason: string;
}

const validPoint = (p: ConsentLocationPoint): boolean =>
  Number.isFinite(p.latitude) &&
  Number.isFinite(p.longitude) &&
  p.latitude >= -90 && p.latitude <= 90 &&
  p.longitude >= -180 && p.longitude <= 180 &&
  (p.accuracy_m === null || (Number.isFinite(p.accuracy_m) && p.accuracy_m >= 0));

/** Haversine distance between two WGS84 coordinate pairs, in metres. */
export function distanceBetweenPointsMeters(
  a: Pick<ConsentLocationPoint, 'latitude' | 'longitude'>,
  b: Pick<ConsentLocationPoint, 'latitude' | 'longitude'>,
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const dLat = lat2 - lat1;
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 6_371_008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function assessConsentLocation(input: {
  reference: ConsentLocationPoint | null | undefined;
  capture: ConsentLocationPoint | null | undefined;
}): ConsentLocationAssessment {
  const { reference, capture } = input;
  const inconclusive = (reason: string): ConsentLocationAssessment => ({
    status: 'inconclusive',
    distance_m: null,
    match_radius_m: null,
    discrepancy_radius_m: null,
    reason,
  });

  if (!reference || !capture) return inconclusive('A verified address reference or capture location is missing.');
  if (!validPoint(reference) || !validPoint(capture)) return inconclusive('The supplied coordinates or accuracy values are invalid.');
  if (reference.accuracy_m === null || capture.accuracy_m === null) {
    return inconclusive('GPS accuracy is missing; location cannot be assessed reliably.');
  }
  if (reference.accuracy_m > 50 || capture.accuracy_m > 50) {
    return inconclusive('GPS accuracy is too coarse for a residential address-point comparison.');
  }

  const distance = distanceBetweenPointsMeters(reference, capture);
  const uncertainty = reference.accuracy_m + capture.accuracy_m;
  const matchRadius = Math.max(30, uncertainty + 15);
  const discrepancyRadius = Math.max(250, uncertainty + 100);
  const roundedDistance = Math.round(distance);

  if (distance <= matchRadius) {
    return {
      status: 'consistent',
      distance_m: roundedDistance,
      match_radius_m: Math.round(matchRadius),
      discrepancy_radius_m: Math.round(discrepancyRadius),
      reason: 'The reported capture location is within the configured comparison radius of the declared address reference.',
    };
  }
  if (distance > discrepancyRadius) {
    return {
      status: 'discrepancy',
      distance_m: roundedDistance,
      match_radius_m: Math.round(matchRadius),
      discrepancy_radius_m: Math.round(discrepancyRadius),
      reason: 'The reported capture location is materially outside the declared-address comparison radius.',
    };
  }
  return {
    status: 'inconclusive',
    distance_m: roundedDistance,
    match_radius_m: Math.round(matchRadius),
    discrepancy_radius_m: Math.round(discrepancyRadius),
    reason: 'The capture is outside the match radius but within the uncertainty band; a person must review it.',
  };
}
