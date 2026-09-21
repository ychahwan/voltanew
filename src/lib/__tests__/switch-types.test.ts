import { describe, expect, it } from "vitest";
import {
  normalizeSwitchTypeDef,
  normalizeSwitchTypes,
  parseSwitchTypeLabel,
  resolveSwitchFixedCost,
  switchTypeLabel,
  switchTypeLabels,
} from "../switch-types";

describe("switchTypeLabel / parseSwitchTypeLabel", () => {
  it("derives canonical labels from capacity + kind", () => {
    expect(switchTypeLabel({ capacity: 10, kind: "mono" })).toBe("10A");
    expect(switchTypeLabel({ capacity: 30, kind: "triphase" })).toBe("30A-3Φ");
  });

  it("round-trips canonical labels", () => {
    for (const def of [{ capacity: 5, kind: "mono" as const }, { capacity: 25, kind: "triphase" as const }]) {
      expect(parseSwitchTypeLabel(switchTypeLabel(def))).toEqual(def);
    }
  });

  it("rejects malformed labels", () => {
    expect(parseSwitchTypeLabel("TRIPHASE")).toBeNull();
    expect(parseSwitchTypeLabel("10")).toBeNull();
    expect(parseSwitchTypeLabel("abcA")).toBeNull();
    expect(parseSwitchTypeLabel("")).toBeNull();
  });
});

describe("normalizeSwitchTypeDef", () => {
  const base = { capacity: "15", kind: "mono", fixedCost: "400" };

  it("accepts a valid definition", () => {
    expect(normalizeSwitchTypeDef(base, [])).toEqual({ def: { capacity: 15, kind: "mono", fixedCost: 400 } });
  });

  it("allows omitting the fixed cost", () => {
    expect(normalizeSwitchTypeDef({ capacity: 7, kind: "triphase" }, [])).toEqual({
      def: { capacity: 7, kind: "triphase" },
    });
  });

  it("rejects invalid capacity", () => {
    expect(normalizeSwitchTypeDef({ ...base, capacity: "0" }, [])).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, capacity: "-5" }, [])).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, capacity: "7.5" }, [])).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, capacity: "1001" }, [])).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, capacity: "abc" }, [])).toHaveProperty("error");
  });

  it("rejects unknown wiring kinds", () => {
    expect(normalizeSwitchTypeDef({ ...base, kind: "quad" }, [])).toHaveProperty("error");
  });

  it("rejects invalid fixed costs", () => {
    expect(normalizeSwitchTypeDef({ ...base, fixedCost: "-1" }, [])).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, fixedCost: "2.5" }, [])).toHaveProperty("error");
  });

  it("rejects duplicate capacity+kind within the catalog", () => {
    const existing = [{ capacity: 15, kind: "mono" as const }];
    expect(normalizeSwitchTypeDef({ ...base, capacity: "15", kind: "mono" }, existing)).toHaveProperty("error");
    expect(normalizeSwitchTypeDef({ ...base, capacity: "15", kind: "triphase" }, existing)).not.toHaveProperty(
      "error",
    );
  });
});

describe("normalizeSwitchTypes", () => {
  it("filters invalid rows and duplicates", () => {
    const out = normalizeSwitchTypes([
      { capacity: "5", kind: "mono", fixedCost: "200" },
      { capacity: "0", kind: "mono" },
      { capacity: "10", kind: "mono" },
      { capacity: "10", kind: "mono" },
    ]);
    expect(out).toEqual([
      { capacity: 5, kind: "mono", fixedCost: 200 },
      { capacity: 10, kind: "mono" },
    ]);
  });
});

describe("switchTypeLabels", () => {
  it("orders mono by capacity first, triphase last", () => {
    const labels = switchTypeLabels([
      { capacity: 30, kind: "triphase" },
      { capacity: 20, kind: "mono" },
      { capacity: 5, kind: "mono" },
      { capacity: 15, kind: "triphase" },
    ]);
    expect(labels).toEqual(["5A", "20A", "15A-3Φ", "30A-3Φ"]);
  });
});

describe("resolveSwitchFixedCost", () => {
  const catalog = [
    { capacity: 10, kind: "mono" as const, fixedCost: 350 },
    { capacity: 30, kind: "triphase" as const, fixedCost: 1500 },
    { capacity: 5, kind: "mono" as const }, // no fixedCost on purpose
  ];

  it("resolves from the catalog by capacity+kind", () => {
    expect(resolveSwitchFixedCost("10A", catalog)).toBe(350);
    expect(resolveSwitchFixedCost("30A-3Φ", catalog)).toBe(1500);
  });

  it("treats a catalog entry without a fixed cost as 0, not as a legacy fallback", () => {
    expect(resolveSwitchFixedCost("5A", catalog)).toBe(0);
  });

  it("returns null for labels absent from the catalog", () => {
    expect(resolveSwitchFixedCost("99A", catalog)).toBeNull();
    expect(resolveSwitchFixedCost("15A-3Φ", catalog)).toBeNull();
  });

  it("returns null for legacy strings like TRIPHASE — no legacy fallback", () => {
    expect(resolveSwitchFixedCost("TRIPHASE", catalog)).toBeNull();
  });
});
