import { describe, expect, it } from "vitest";
import { tenantScopeKey } from "./tenant-scope-key";

describe("workspace-scoped page key", () => {
  it("changes when a user switches tenant context", () => {
    expect(tenantScopeKey("user-a", "tenant-a")).not.toBe(
      tenantScopeKey("user-a", "tenant-b"),
    );
  });

  it("uses a distinct key for the platform overview", () => {
    expect(tenantScopeKey("user-a", null)).toBe("user-a:platform-overview");
    expect(tenantScopeKey("user-a", undefined)).toBe("user-a:platform-overview");
    expect(tenantScopeKey("user-a", null)).not.toBe(
      tenantScopeKey("user-a", "tenant-a"),
    );
  });

  it("changes when the authenticated user changes within the same tenant", () => {
    expect(tenantScopeKey("user-a", "tenant-a")).not.toBe(
      tenantScopeKey("user-b", "tenant-a"),
    );
  });

  it("keeps an anonymous fallback distinct from authenticated page state", () => {
    expect(tenantScopeKey(null, null)).toBe("anonymous:platform-overview");
    expect(tenantScopeKey("user-a", null)).not.toBe(
      tenantScopeKey(null, null),
    );
  });
});
