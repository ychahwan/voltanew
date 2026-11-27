import { ROLES, type Role } from "./api";

/** Every route file inside (app)/ — expo-router registers ALL of them. */
export const ALL_APP_ROUTES = [
  "home",
  "cabinet-locations",
  "meter-scan",
  "manual-reading",
  "tasks",
  "scan",
  "collections",
  "approvals",
  "bills",
  "search",
] as const;

/**
 * Can this role have this (app)/ route open? Pure logic so tests (and the
 * layout) share ONE source of truth.
 *
 * FAIL-CLOSED semantics: a route that is unknown to the app (a future screen
 * file not yet in ALL_APP_ROUTES, or a bogus deep link like "unknownpage")
 * is NOT allowed, so the layout redirects rather than rendering it. The
 * anonymous group header segment ("(app)" with no screen) is treated as
 * neutral to avoid redirect loops during navigation transitions.
 */
export function isRouteAllowed(routeName: string | undefined, role: Role | undefined): boolean {
  if (!routeName || routeName === "" || routeName === "(app)") return true;
  if (!(ALL_APP_ROUTES as readonly string[]).includes(routeName)) return false;
  if (routeName === "cabinet-locations" || routeName === "meter-scan" || routeName === "manual-reading") {
    return role === ROLES.TENANT_ADMIN || role === ROLES.FIELD_OPERATOR;
  }
  return tabsForRole(role).some((tab) => tab.href === `/(app)/${routeName}`);
}

/**
 * Role-aware landing route. Mirrors the web app's role gates, but oriented
 * around each role's primary on-site job:
 * - field_operator / office_operator → their task queue
 * - collector → collections workflow
 * - tenant admin → payment approvals inbox
 * - platform admin → NOT allowed on mobile (web-only; see mobileAllowed)
 */
export type AppRoute =
  | "/(app)/home"
  | "/(app)/tasks"
  | "/(app)/scan"
  | "/(app)/collections"
  | "/(app)/approvals"
  | "/(app)/bills"
  | "/(app)/search"
  | "/(auth)/login"
  | "/(auth)/change-password";

export function homeRouteForRole(role: Role | undefined): AppRoute {
  switch (role) {
    case ROLES.COLLECTOR:
      return "/(app)/collections";
    case ROLES.TENANT_ADMIN:
      return "/(app)/home";
    case ROLES.CUSTOMER:
      return "/(app)/bills";
    case ROLES.OFFICE_OPERATOR:
    case ROLES.FIELD_OPERATOR:
    default:
      return "/(app)/tasks";
  }
}

/** Hidden tabs remain registered, so Back must follow visits rather than route order. */
export function tabNavigationForRole(role: Role | undefined) {
  return {
    initialRouteName: homeRouteForRole(role).split("/").pop()!,
    backBehavior: "history" as const,
  };
}

/**
 * Android Back must never pop the tab navigator into a stale or hidden route
 * (that crashed field operators/collectors). On the role's home tab Back exits
 * the app; anywhere else it returns to the home tab.
 */
export function hardwareBackAction(
  role: Role | undefined,
  routeName: string | undefined,
): "exit" | "home" {
  const home = homeRouteForRole(role).split("/").pop();
  return routeName === home ? "exit" : "home";
}

/** @deprecated kept for callers/tests: customers stay on bills. */
export function customerHardwareBackAction(
  role: Role | undefined,
  routeName: string | undefined,
): "stay" | "bills" | null {
  if (role !== ROLES.CUSTOMER) return null;
  return routeName === "bills" ? "stay" : "bills";
}

/**
 * Mobile is for recognized tenant roles only. Platform admins administer
 * tenants on the web, and unassigned/malformed roles are blocked here.
 */
export function mobileAllowed(role: unknown): boolean {
  return role === ROLES.TENANT_ADMIN ||
    role === ROLES.OFFICE_OPERATOR ||
    role === ROLES.FIELD_OPERATOR ||
    role === ROLES.COLLECTOR ||
    role === ROLES.CUSTOMER;
}

/**
 * The role's primary action — rendered as the raised tab in the middle of the
 * floating tab bar. It must already be one of the role's own tabs; `null`
 * means the bar has no raised button (single-purpose roles, and collectors,
 * whose three tabs read better as one flat row).
 */
export function centerTabForRole(role: Role | undefined): string | null {
  switch (role) {
    case ROLES.TENANT_ADMIN:
      return "approvals";
    case ROLES.FIELD_OPERATOR:
      return "scan";
    default:
      return null;
  }
}

/** Human labels for roles (used on the login screen / profile chip). */
export function roleLabel(role: Role | undefined): string {
  switch (role) {
    case ROLES.PLATFORM_ADMIN:
      return "Platform admin";
    case ROLES.TENANT_ADMIN:
      return "Tenant admin";
    case ROLES.OFFICE_OPERATOR:
      return "Office operator";
    case ROLES.FIELD_OPERATOR:
      return "Field operator";
    case ROLES.COLLECTOR:
      return "Collector";
    case ROLES.CUSTOMER:
      return "Customer";
    default:
      return "Unassigned";
  }
}

/** Which tabs each role sees in the bottom navigation. */
export interface TabDef {
  href: string;
  label: string;
  icon: "home" | "clipboard" | "camera" | "server" | "cash" | "check" | "receipt" | "search";
}

export function tabsForRole(role: Role | undefined): TabDef[] {
  switch (role) {
    case ROLES.FIELD_OPERATOR:
      return [
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
        { href: "/(app)/scan", label: "Cabinets", icon: "server" },
      ];
    case ROLES.COLLECTOR:
      return [
        { href: "/(app)/collections", label: "Collect", icon: "cash" },
        { href: "/(app)/search", label: "Search", icon: "search" },
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
      ];
    case ROLES.TENANT_ADMIN:
      return [
        { href: "/(app)/home", label: "Home", icon: "home" },
        { href: "/(app)/search", label: "Search", icon: "search" },
        { href: "/(app)/approvals", label: "Approvals", icon: "check" },
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
        { href: "/(app)/scan", label: "Cabinets", icon: "server" },
      ];
    case ROLES.OFFICE_OPERATOR:
      return [
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
      ];
    case ROLES.CUSTOMER:
      return [{ href: "/(app)/bills", label: "My bills", icon: "receipt" }];
    default:
      return [];
  }
}
