import { describe, expect, it } from "vitest";
import { collectorFilterOptions, matchesCollectorFilter } from "../collections-view";

describe("Collections collector filter", () => {
  it("offers only collector and tenant-admin actors, keyed by user ID", () => {
    const options = collectorFilterOptions([
      { collectedBy: "collector-1", collectorName: "Alex", collectorRole: "collector" },
      { collectedBy: "collector-2", collectorName: "Alex", collectorRole: "collector" },
      { collectedBy: "collector-1", collectorName: "Alex", collectorRole: "collector" },
      { collectedBy: "admin-1", collectorName: "Taylor", collectorRole: "tenant_admin" },
      { collectedBy: "platform-1", collectorName: "Alex", collectorRole: "platform_admin" },
      { collectedBy: "office-1", collectorName: "Morgan", collectorRole: "office_operator" },
      { collectedBy: "field-1", collectorName: "Pat", collectorRole: "field_operator" },
      { collectedBy: "customer-1", collectorName: "Robin", collectorRole: "customer" },
    ]);

    expect(options).toEqual([
      { value: "collector-1", label: "Alex" },
      { value: "collector-2", label: "Alex" },
      { value: "admin-1", label: "Taylor" },
    ]);
  });

  it("matches collection rows by collector ID, not a shared display name", () => {
    expect(matchesCollectorFilter({ collectedBy: "collector-1" }, "collector-1")).toBe(true);
    expect(matchesCollectorFilter({ collectedBy: "collector-2" }, "collector-1")).toBe(false);
  });

  it("does not offer missing or blank collector records", () => {
    expect(collectorFilterOptions([
      { collectedBy: "deleted", collectorName: "—" },
      { collectedBy: "unknown", collectorName: "Unknown" },
    ])).toEqual([]);
  });
});
