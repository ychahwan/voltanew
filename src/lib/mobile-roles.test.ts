import { describe, expect, it } from "vitest";
import {
  ALL_APP_ROUTES,
  customerHardwareBackAction,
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
  it("keeps Android Back inside the customer's one-tab app", () => {
    expect(customerHardwareBackAction(ROLES.CUSTOMER, "bills")).toBe("stay");
    expect(customerHardwareBackAction(ROLES.CUSTOMER, "home")).toBe("bills");
    expect(customerHardwareBackAction(ROLES.TENANT_ADMIN, "home")).toBeNull();
  });

  it("keeps every Expo app screen explicitly listed in the route registry", () => {
    expect([...ALL_APP_ROUTES].sort()).toEqual([
      "approvals",
      "bills",
      "cabinet-locations",
      "collections",
      "home",
      "manual-reading",
      "meter-scan",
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
        const isHiddenCabinetToolRoute =
          (route === "cabinet-locations" || route === "meter-scan" || route === "manual-reading") &&
          (role === ROLES.TENANT_ADMIN || role === ROLES.FIELD_OPERATOR);
        expect(isRouteAllowed(route, role)).toBe(
          allowedRoutes.includes(route) || isHiddenCabinetToolRoute,
        );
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

  it("allows cabinet GPS editing to field operators and tenant admins only", () => {
    expect(isRouteAllowed("cabinet-locations", ROLES.FIELD_OPERATOR)).toBe(true);
    expect(isRouteAllowed("cabinet-locations", ROLES.TENANT_ADMIN)).toBe(true);
    expect(isRouteAllowed("cabinet-locations", ROLES.OFFICE_OPERATOR)).toBe(false);
    expect(isRouteAllowed("cabinet-locations", ROLES.COLLECTOR)).toBe(false);
    expect(isRouteAllowed("cabinet-locations", ROLES.CUSTOMER)).toBe(false);
    expect(isRouteAllowed("cabinet-locations", ROLES.PLATFORM_ADMIN)).toBe(false);
    expect(tabsForRole(ROLES.FIELD_OPERATOR).some((tab) => tab.href.includes("cabinet-locations"))).toBe(false);
    expect(tabsForRole(ROLES.TENANT_ADMIN).some((tab) => tab.href.includes("cabinet-locations"))).toBe(false);
  });

  it("labels the role tab Cabinets while keeping photo capture as a hidden screen", () => {
    for (const role of [ROLES.TENANT_ADMIN, ROLES.FIELD_OPERATOR]) {
      const cabinets = tabsForRole(role).find((tab) => tab.href.endsWith("/scan"));
      expect(cabinets?.label).toBe("Cabinets");
      expect(cabinets?.icon).toBe("server");
      expect(isRouteAllowed("meter-scan", role)).toBe(true);
    }
    expect(isRouteAllowed("meter-scan", ROLES.OFFICE_OPERATOR)).toBe(false);
    expect(isRouteAllowed("meter-scan", ROLES.COLLECTOR)).toBe(false);
    expect(isRouteAllowed("meter-scan", ROLES.CUSTOMER)).toBe(false);
  });

  it("allows only field operators and tenant admins to open manual meter entry", () => {
    expect(isRouteAllowed("manual-reading", ROLES.FIELD_OPERATOR)).toBe(true);
    expect(isRouteAllowed("manual-reading", ROLES.TENANT_ADMIN)).toBe(true);
    for (const role of [ROLES.OFFICE_OPERATOR, ROLES.COLLECTOR, ROLES.CUSTOMER, ROLES.PLATFORM_ADMIN]) {
      expect(isRouteAllowed("manual-reading", role)).toBe(false);
    }
    expect(tabsForRole(ROLES.FIELD_OPERATOR).some((tab) => tab.href.includes("manual-reading"))).toBe(false);
    expect(tabsForRole(ROLES.TENANT_ADMIN).some((tab) => tab.href.includes("manual-reading"))).toBe(false);
  });
});
