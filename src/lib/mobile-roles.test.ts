import { describe, expect, it } from "vitest";
import {
  ALL_APP_ROUTES,
  isRouteAllowed,
  mobileAllowed,
  tabsForRole,
} from "../../mobile/src/lib/roles";
import { ROLES, type Role } from "../../mobile/src/lib/api";

const expectedRoutes: Record<Role, string[]> = {
  [ROLES.PLATFORM_ADMIN]: [],
  [ROLES.TENANT_ADMIN]: ["home", "search", "approvals", "tasks", "scan"],
  [ROLES.OFFICE_OPERATOR]: ["tasks"],
  [ROLES.FIELD_OPERATOR]: ["tasks", "scan"],
  [ROLES.COLLECTOR]: ["collections", "search", "tasks"],
  [ROLES.CUSTOMER]: ["bills"],
};

describe("mobile role route policy", () => {
  it("keeps every Expo app screen explicitly listed in the route registry", () => {
    expect([...ALL_APP_ROUTES].sort()).toEqual([
      "approvals",
      "bills",
      "collections",
      "home",
      "scan",
      "search",
      "tasks",
    ]);
  });

  it.each(Object.entries(expectedRoutes) as [Role, string[]][])(
    "%s can open only its assigned screens, including by direct route",
    (role, allowedRoutes) => {
      expect(tabsForRole(role).map((tab) => tab.href.split("/").pop())).toEqual(allowedRoutes);
      for (const route of ALL_APP_ROUTES) {
        expect(isRouteAllowed(route, role)).toBe(allowedRoutes.includes(route));
      }
      expect(isRouteAllowed("unregistered-screen", role)).toBe(false);
    },
  );

  it("blocks unknown roles and platform administrators from mobile", () => {
    expect(mobileAllowed(ROLES.PLATFORM_ADMIN)).toBe(false);
    expect(mobileAllowed("unexpected_role")).toBe(false);
    expect(mobileAllowed(undefined)).toBe(false);
    expect(isRouteAllowed("approvals", undefined)).toBe(false);
  });
});
