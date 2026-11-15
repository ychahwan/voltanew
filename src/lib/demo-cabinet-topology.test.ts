import { describe, expect, it } from "vitest";
import {
  demoElectricityParentId,
  demoTvParentId,
} from "./demo-cabinet-topology";

describe("demo cabinet topology", () => {
  it("connects zone electricity roots under the first main feed", () => {
    expect(demoElectricityParentId(0, 0, [], undefined, () => 0)).toBeUndefined();
    expect(demoElectricityParentId(1, 0, ["EL-001"], undefined, () => 0)).toBe("EL-001");
  });

  it("branches each zone from its own root and keeps electricity parents same-kind", () => {
    const roots = ["EL-001", "EL-016", "EL-031"];
    expect(demoElectricityParentId(1, 1, roots, "EL-016", () => 0)).toBe("EL-016");
    expect(demoElectricityParentId(1, 6, roots, "EL-021", () => 0)).toBe("EL-021");
    expect(demoElectricityParentId(1, 6, roots, "EL-021", () => 1)).toBe("EL-016");
    for (const parent of ["EL-001", "EL-016", "EL-021"]) {
      expect(parent).toMatch(/^EL-/);
    }
  });

  it("keeps the TV cabinet tree separate and same-kind", () => {
    expect(demoTvParentId(0, [])).toBeUndefined();
    expect(demoTvParentId(1, ["TV-001"])).toBe("TV-001");
    expect(demoTvParentId(5, ["TV-001", "TV-002", "TV-003"])).toBe("TV-001");
  });
});
