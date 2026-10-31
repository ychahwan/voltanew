import { describe, expect, it } from "vitest";
import { assessCabinetImpact, assessCabinetOutage } from "../cabinet-impact";

describe("assessCabinetImpact", () => {
  it("sums the selected cabinet and unique downstream cabinets", () => {
    const result = assessCabinetImpact(
      [
        { id: "source", amperage: 20, switchCount: 2, customerCount: 2 },
        { id: "selected", parentId: "source", amperage: 10, switchCount: 1, customerCount: 1 },
        { id: "child", parentId: "selected", amperage: 30, switchCount: 3, customerCount: 3 },
        { id: "leaf", parentId: "child", amperage: 40, switchCount: 4, customerCount: 4 },
        { id: "sibling", parentId: "source", amperage: 50, switchCount: 5, customerCount: 5 },
      ],
      "selected",
    );

    expect(result).toEqual({
      affectedCabinetCount: 3,
      downstreamCabinetCount: 2,
      amperage: 80,
      switchCount: 8,
      customerCount: 8,
    });
  });

  it("does not double-count cycles and treats missing cabinet metrics as zero in sums", () => {
    const result = assessCabinetImpact(
      [
        { id: "a", amperage: 10, switchCount: 1, customerCount: 1 },
        { id: "b", parentId: "a", amperage: null, switchCount: 2, customerCount: 2 },
        { id: "c", parentId: "b", amperage: 30, switchCount: 3, customerCount: 3 },
        { id: "a", parentId: "c", amperage: 10, switchCount: 1, customerCount: 1 },
      ],
      "a",
    );

    expect(result).toEqual({
      affectedCabinetCount: 3,
      downstreamCabinetCount: 2,
      amperage: 40,
      switchCount: 6,
      customerCount: 6,
    });
  });

  it("keeps a total unavailable when every cabinet value for that metric is missing", () => {
    const result = assessCabinetImpact(
      [
        { id: "source", parentId: "selected", amperage: null },
        { id: "selected", parentId: "source", amperage: undefined },
      ],
      "selected",
    );

    expect(result?.amperage).toBeNull();
  });

  it("returns null when the selected cabinet is absent", () => {
    expect(assessCabinetImpact([], "missing")).toBeNull();
  });
});

describe("assessCabinetOutage", () => {
  it("combines multiple simulated trips and counts shared descendants once", () => {
    const result = assessCabinetOutage(
      [
        { id: "source", amperage: 100, switchCount: 10, customerCount: 40 },
        { id: "left", parentId: "source", amperage: 20, switchCount: 2, customerCount: 8 },
        { id: "right", parentId: "source", amperage: 30, switchCount: 3, customerCount: 9 },
        { id: "shared", parentId: "left", amperage: 40, switchCount: 4, customerCount: 10 },
        { id: "leaf", parentId: "shared", amperage: 50, switchCount: 5, customerCount: 11 },
      ],
      ["left", "shared"],
    );

    expect(result).toEqual({
      affectedCabinetCount: 3,
      downstreamCabinetCount: 1,
      amperage: 110,
      switchCount: 11,
      customerCount: 29,
      affectedCabinetIds: ["left", "shared", "leaf"],
      trippedCabinetCount: 2,
    });
  });

  it("ignores unknown cabinet IDs and returns null when none can be simulated", () => {
    expect(assessCabinetOutage([{ id: "cabinet", amperage: 1 }], ["missing"])).toBeNull();
  });
});
