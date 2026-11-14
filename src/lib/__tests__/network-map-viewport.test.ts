import { describe, expect, it } from "vitest";
import { isValidMapCoordinate, NETWORK_MAP_TILE_URL, primaryMapCluster } from "../network-map-viewport";

describe("network map initial viewport", () => {
  it("fits the local cabinet cluster instead of a remote coordinate outlier", () => {
    const local = [
      { id: "a", lat: 33.8938, lng: 35.5018 },
      { id: "b", lat: 33.9, lng: 35.51 },
      { id: "c", lat: 33.91, lng: 35.49 },
    ];
    expect(primaryMapCluster([...local, { id: "bad-gps", lat: 0, lng: 0 }])).toEqual(local);
  });

  it("uses the preferred Lebanon cluster when equally sized groups exist", () => {
    expect(primaryMapCluster([
      { id: "beirut", lat: 33.9, lng: 35.5 },
      { id: "beirut-nearby", lat: 33.95, lng: 35.55 },
      { id: "remote-a", lat: 40, lng: -74 },
      { id: "remote-b", lat: 40.1, lng: -74.1 },
    ]).map(({ id }) => id)).toEqual(["beirut", "beirut-nearby"]);
  });

  it("keeps only valid finite latitude/longitude pairs", () => {
    expect(isValidMapCoordinate(33.9, 35.5)).toBe(true);
    expect(isValidMapCoordinate(Number.NaN, 35.5)).toBe(false);
    expect(isValidMapCoordinate(91, 35.5)).toBe(false);
    expect(isValidMapCoordinate(33.9, 181)).toBe(false);
  });

  it("uses the canonical OpenStreetMap tile URL", () => {
    expect(NETWORK_MAP_TILE_URL).toBe("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
  });
});
