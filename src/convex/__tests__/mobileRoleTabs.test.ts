import { describe, expect, it } from "vitest";
import { ROLES } from "../../../mobile/src/lib/api";
import { isRouteAllowed, mobileAllowed, tabsForRole } from "../../../mobile/src/lib/roles";

const APP_ROUTES = ["home", "tasks", "scan", "collections", "approvals", "bills", "search"] as const;

describe("mobile role navigation", () => {
  it("shows payment approvals only to the tenant administrator", () => {
    for (const role of Object.values(ROLES)) {
      const approvalsVisible = tabsForRole(role).some((tab) => tab.href === "/(app)/approvals");
      expect(approvalsVisible).toBe(role === ROLES.TENANT_ADMIN);
    }
  });

  it("keeps collection search available to collectors", () => {
    expect(tabsForRole(ROLES.COLLECTOR).map((tab) => tab.href)).toContain("/(app)/search");
  });

  it("each role's tab set is exactly the routes it may open", () => {
    for (const role of Object.values(ROLES)) {
      const tabRoutes = tabsForRole(role).map((tab) => tab.href.replace("/(app)/", ""));
      for (const route of APP_ROUTES) {
        expect(isRouteAllowed(route, role)).toBe(tabRoutes.includes(route));
      }
    }
  });

  it("fails closed on routes unknown or unlisted in (app)/", () => {
    // A future screen file not yet in ALL_APP_ROUTES, or a bogus deep link,
    // must never render for any role.
    for (const role of Object.values(ROLES)) {
      expect(isRouteAllowed("unknownpage", role)).toBe(false);
    }
  });

  it("treats transient group/empty segments as neutral to avoid redirect loops", () => {
    for (const role of Object.values(ROLES)) {
      expect(isRouteAllowed("(app)", role)).toBe(true);
      expect(isRouteAllowed(undefined, role)).toBe(true);
      expect(isRouteAllowed("", role)).toBe(true);
    }
  });

  it("blocks platform, unassigned and malformed roles from mobile", () => {
    expect(mobileAllowed(ROLES.PLATFORM_ADMIN)).toBe(false);
    expect(mobileAllowed(undefined)).toBe(false);
    expect(mobileAllowed("legacy_unknown")).toBe(false);
    for (const role of [ROLES.TENANT_ADMIN, ROLES.OFFICE_OPERATOR, ROLES.FIELD_OPERATOR, ROLES.COLLECTOR, ROLES.CUSTOMER]) {
      expect(mobileAllowed(role)).toBe(true);
    }
  });
});
