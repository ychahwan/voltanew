import { describe, expect, it } from "vitest";
import {
  ALL_TRIGGERS,
  TRIGGER_GROUPS,
  triggerMeta,
  triggerSummary,
} from "../triggers";

describe("trigger metadata", () => {
  it("covers exactly the two vocabularies: cabinets (3) + network (3)", () => {
    expect(ALL_TRIGGERS).toHaveLength(6);
    expect(TRIGGER_GROUPS).toHaveLength(2);
    expect(TRIGGER_GROUPS.map((g) => g.family)).toEqual([
      "cabinet",
      "network",
    ]);
  });

  it("keeps cabinet and network vocabularies disjoint", () => {
    const cabinet = new Set(TRIGGER_GROUPS[0].triggers.map((t) => t.value));
    const network = new Set(TRIGGER_GROUPS[1].triggers.map((t) => t.value));
    for (const v of cabinet) expect(network.has(v)).toBe(false);
    expect([...cabinet].sort()).toEqual([
      "maintenance",
      "offline",
      "operational",
    ]);
    expect([...network].sort()).toEqual(["active", "archived", "suspended"]);
  });

  it("labels are human-readable (capitalized, not the raw value only)", () => {
    for (const t of ALL_TRIGGERS) {
      expect(t.label).not.toBe(t.value);
      expect(t.label[0]).toBe(t.label[0].toUpperCase());
      expect(t.hint.length).toBeGreaterThan(5);
    }
  });

  it("triggerMeta returns matching metadata and falls back for unknown values", () => {
    expect(triggerMeta("maintenance").label).toBe("Maintenance");
    expect(triggerMeta("suspended").hint).toContain("suspended");
    const unknown = triggerMeta("wobble");
    expect(unknown.label).toBe("wobble");
    expect(unknown.hint).toContain("wobble");
  });

  it("triggerSummary names the device family and the status label", () => {
    expect(triggerSummary("operational")).toBe("Cabinets · Operational");
    expect(triggerSummary("suspended")).toBe(
      "TV cables & switches · Suspended",
    );
    // Unknown values degrade to the raw string.
    expect(triggerSummary("wobble")).toBe("wobble");
  });
});
