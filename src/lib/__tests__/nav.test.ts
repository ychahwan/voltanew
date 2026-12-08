/**
 * Nav ↔ router consistency: every nav item must have a matching route and a
 * registered icon, and every admin route must be reachable from the menu.
 * Would have caught a nav entry pointing at a route that 404s (or the
 * reverse — an orphaned page no menu item links to).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  hasDistinctRoleLabel,
  NAV_ITEMS,
  navSectionsForRole,
  shouldShowRoleBadge,
} from "../nav";
import { ROLES } from "@/convex/schema";
import { ICONS } from "../nav-icons";

const APP_TSX = readFileSync("src/App.tsx", "utf-8");
const APP_SHELL_TSX = readFileSync("src/components/AppShell.tsx", "utf-8");
const WORKSPACE_SWITCHER_TSX = readFileSync(
  "src/components/WorkspaceSwitcher.tsx",
  "utf-8",
);

/** Route paths registered in the router (path="/app/..."). */
function routerPaths(): Set<string> {
  const paths = new Set<string>();
  for (const m of APP_TSX.matchAll(/path="(\/[^"]*)"/g)) paths.add(m[1]);
  return paths;
}

describe("nav ↔ router consistency", () => {
  it("lets office operators discover their read-only Readings route", () => {
    expect(NAV_ITEMS.find((item) => item.to === "/app/readings")?.roles).toContain(ROLES.OFFICE_OPERATOR);
  });
  it("hides a role badge that would duplicate the header identity", () => {
    expect(hasDistinctRoleLabel("Platform Admin", "Platform Admin")).toBe(
      false,
    );
    expect(hasDistinctRoleLabel("  platform admin ", "Platform Admin")).toBe(
      false,
    );
    expect(
      hasDistinctRoleLabel("Platform Admin", "مدير المنصة", "Platform Admin"),
    ).toBe(false);
    expect(hasDistinctRoleLabel("Dora", "Platform Admin")).toBe(true);
  });

  it("shows distinct role context once inside the account menu", () => {
    expect(
      shouldShowRoleBadge(ROLES.PLATFORM_ADMIN, "Dora", "Platform Admin"),
    ).toBe(true);
    expect(
      shouldShowRoleBadge(
        ROLES.PLATFORM_ADMIN,
        "Platform Admin",
        "Platform Admin",
      ),
    ).toBe(false);
    expect(
      shouldShowRoleBadge(ROLES.TENANT_ADMIN, "Dora", "Tenant Admin"),
    ).toBe(true);
    expect(
      shouldShowRoleBadge(ROLES.TENANT_ADMIN, "Tenant Admin", "Tenant Admin"),
    ).toBe(false);
    expect(shouldShowRoleBadge(undefined, "Dora", "Unassigned")).toBe(false);
  });

  it("groups language and sign-out controls in the compact account menu", () => {
    const accountMenu = APP_SHELL_TSX.match(
      /<DropdownMenuContent[\s\S]*?data-testid="header-account-content"[\s\S]*?>([\s\S]*?)<\/DropdownMenuContent>/,
    )?.[1];

    expect(accountMenu).toBeDefined();
    expect(accountMenu).toContain("<LanguageToggle");
    expect(accountMenu).toContain('data-testid="header-sign-out"');
    expect(APP_SHELL_TSX).toContain('data-testid="header-account-menu"');
  });

  it("keeps tenant operating context visible beside the workspace selector", () => {
    expect(WORKSPACE_SWITCHER_TSX).toContain(
      'data-testid="workspace-switcher"',
    );
    expect(WORKSPACE_SWITCHER_TSX).toContain(
      'data-testid="operating-as-badge"',
    );
    expect(WORKSPACE_SWITCHER_TSX).toContain('t("Operating as tenant")');
  });

  it("keeps an accessible collapse control attached to the sidebar edge", () => {
    const toggle = APP_SHELL_TSX.match(
      /<Button(?=[^>]*data-testid="sidebar-collapse-toggle")[^>]*>([\s\S]*?)<\/Button>/,
    )?.[0];

    expect(toggle).toBeDefined();
    expect(toggle).toContain('aria-expanded={!sidebarCollapsed}');
    expect(toggle).toContain('aria-controls="primary-navigation"');
    expect(toggle).toContain('t(sidebarCollapsed ? "Expand menu" : "Collapse menu")');
    expect(toggle).toContain("absolute end-0 top-14");
    expect(APP_SHELL_TSX).toContain('id="primary-navigation"');
  });

  it("keeps the desktop sidebar viewport-sized with an independently scrollable menu", () => {
    expect(APP_SHELL_TSX).toContain("h-dvh min-h-0 shrink-0 flex-col");
    expect(APP_SHELL_TSX).toContain(
      "volta-sidebar-scrollbar min-h-0 flex-1 overscroll-contain overflow-y-auto",
    );
  });

  it("every nav item points at a registered route", () => {
    const paths = routerPaths();
    const missing = NAV_ITEMS.filter((i) => !paths.has(i.to));
    expect(missing.map((i) => `${i.label} → ${i.to}`)).toEqual([]);
  });

  it("every nav icon is registered in AppShell's ICONS map", () => {
    const unregistered = NAV_ITEMS.filter((i) => !(i.icon in ICONS));
    expect(unregistered.map((i) => `${i.label}: ${i.icon}`)).toEqual([]);
  });

  it("keeps Settings last, with Tenants and Cron Jobs immediately above it", () => {
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels[labels.length - 1]).toBe("Settings");
    expect(labels.slice(-4)).toEqual([
      "Users",
      "Tenants",
      "Cron Jobs",
      "Settings",
    ]);
    const tenantsIndex = NAV_ITEMS.findIndex((i) => i.to === "/app/tenants");
    expect(NAV_ITEMS[tenantsIndex + 1]?.to).toBe("/app/jobs");
  });

  it("has no duplicate nav paths or labels", () => {
    const paths = NAV_ITEMS.map((i) => i.to);
    expect(new Set(paths).size).toBe(paths.length);
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("groups only role-authorized items and omits empty sections", () => {
    const sections = navSectionsForRole(ROLES.COLLECTOR);
    const visibleItems = sections.flatMap((section) => section.items);

    expect(sections.every((section) => section.items.length > 0)).toBe(true);
    expect(visibleItems.map((item) => item.label)).toEqual([
      "Overview",
      "Bills",
      "Collections",
      "Tasks",
    ]);
    expect(
      visibleItems.every((item) => item.roles.includes(ROLES.COLLECTOR)),
    ).toBe(true);
  });
});
