import { describe, expect, it } from "vitest";
import { tenantScopeKey } from "./tenant-scope-key";

describe("workspace-scoped page key", () => {
  it("changes when a user switches tenant context", () => {
    expect(tenantScopeKey("tenant-a")).not.toBe(tenantScopeKey("tenant-b"));
  });

  it("uses a distinct key for the platform overview", () => {
    expect(tenantScopeKey(null)).toBe("platform-overview");
    expect(tenantScopeKey(undefined)).toBe("platform-overview");
    expect(tenantScopeKey(null)).not.toBe(tenantScopeKey("tenant-a"));
  });
});
