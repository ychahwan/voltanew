export interface DemoCoordinate {
  lat: number;
  lng: number;
}

/**
 * Approximate Dora-area demo centers for North, South, and Industrial zones.
 * The reference point is the Dora populated-place coordinate (33.896111,
 * 35.558611); these offsets keep demo cabinets on the Dora side of the coast.
 */
export const DEMO_DORA_ZONE_CENTERS: readonly DemoCoordinate[] = [
  { lat: 33.899111, lng: 35.559111 },
  { lat: 33.893111, lng: 35.558111 },
  { lat: 33.896111, lng: 35.563611 },
];

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Add repeatable, small location variation around the configured zone center. */
export function jitteredDemoCabinetCoordinates(
  zoneIndex: number,
  rng: () => number,
  spreadDegrees = 0.0024,
): DemoCoordinate {
  const center = DEMO_DORA_ZONE_CENTERS[zoneIndex];
  if (!center) throw new RangeError(`Unknown demo zone index: ${zoneIndex}`);
  if (!Number.isFinite(spreadDegrees) || spreadDegrees < 0) {
    throw new RangeError("Demo coordinate spread must be a non-negative number");
  }

  const jitter = () => round6((rng() - 0.5) * spreadDegrees);
  return {
    lat: round6(center.lat + jitter()),
    lng: round6(center.lng + jitter()),
  };
}
