export interface MapCoordinate {
  id: string;
  lat: number;
  lng: number;
}

export const DEFAULT_NETWORK_MAP_CENTER = { lat: 33.8938, lng: 35.5018 } as const;
export const NETWORK_MAP_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function isValidMapCoordinate(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

/**
 * Use the densest nearby cluster for the initial viewport. Cabinet GPS
 * mistakes or one remote site must not zoom an otherwise local utility map
 * out to a continent; outliers remain in the map data and can be searched.
 */
export function primaryMapCluster(
  points: readonly MapCoordinate[],
  radiusDegrees = 1.5,
  preferredCenter: { lat: number; lng: number } = DEFAULT_NETWORK_MAP_CENTER,
): MapCoordinate[] {
  const valid = points.filter((point) => isValidMapCoordinate(point.lat, point.lng));
  if (valid.length < 2) return [...valid];

  let best: MapCoordinate[] = [];
  let bestCenterDistance = Number.POSITIVE_INFINITY;
  for (const center of valid) {
    const cluster = valid.filter((point) =>
      Math.abs(point.lat - center.lat) <= radiusDegrees &&
      Math.abs(point.lng - center.lng) <= radiusDegrees,
    );
    const centerDistance = Math.hypot(
      center.lat - preferredCenter.lat,
      center.lng - preferredCenter.lng,
    );
    if (cluster.length > best.length ||
      (cluster.length === best.length && centerDistance < bestCenterDistance)) {
      best = cluster;
      bestCenterDistance = centerDistance;
    }
  }
  return best;
}
