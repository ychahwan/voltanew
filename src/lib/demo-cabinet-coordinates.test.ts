import { describe, expect, it } from "vitest";
import {
  DEMO_DORA_ZONE_CENTERS,
  jitteredDemoCabinetCoordinates,
} from "./demo-cabinet-coordinates";

describe("Dora demo cabinet coordinates", () => {
  it("keeps every demo zone centered in the Dora, Lebanon service area", () => {
    for (const center of DEMO_DORA_ZONE_CENTERS) {
      expect(center.lat).toBeGreaterThanOrEqual(33.89);
      expect(center.lat).toBeLessThanOrEqual(33.905);
      expect(center.lng).toBeGreaterThanOrEqual(35.55);
      expect(center.lng).toBeLessThanOrEqual(35.57);
    }
  });

  it("adds deterministic, bounded variation around each zone center", () => {
    const samples = [0, 0.25, 0.5, 0.75, 1];
    for (let zoneIndex = 0; zoneIndex < DEMO_DORA_ZONE_CENTERS.length; zoneIndex++) {
      for (const sample of samples) {
        const rng = () => sample;
        const coordinate = jitteredDemoCabinetCoordinates(zoneIndex, rng, 0.0024);
        const center = DEMO_DORA_ZONE_CENTERS[zoneIndex]!;
        expect(Math.abs(coordinate.lat - center.lat)).toBeLessThanOrEqual(0.001201);
        expect(Math.abs(coordinate.lng - center.lng)).toBeLessThanOrEqual(0.001201);
      }
    }
  });

  it("rejects a zone index that has no configured demo center", () => {
    expect(() => jitteredDemoCabinetCoordinates(99, () => 0.5)).toThrow(/zone index/i);
  });
});
