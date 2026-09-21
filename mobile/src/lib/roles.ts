import { ROLES, type Role } from "./api";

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

/**
 * Platform admins administer the whole platform (all tenants) from the web
 * dashboard — the mobile app is scoped to a single tenant's field work, so
 * platform_admin sign-ins are blocked and shown a "use the web" screen.
 */
export function mobileAllowed(role: Role | undefined): boolean {
  return role !== ROLES.PLATFORM_ADMIN;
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
  icon: "home" | "clipboard" | "camera" | "cash" | "check" | "receipt" | "search";
}

export function tabsForRole(role: Role | undefined): TabDef[] {
  switch (role) {
    case ROLES.FIELD_OPERATOR:
      return [
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
        { href: "/(app)/scan", label: "Meter scan", icon: "camera" },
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
        { href: "/(app)/scan", label: "Meter scan", icon: "camera" },
      ];
    case ROLES.OFFICE_OPERATOR:
      return [
        { href: "/(app)/tasks", label: "Tasks", icon: "clipboard" },
        { href: "/(app)/approvals", label: "Approvals", icon: "check" },
      ];
    case ROLES.CUSTOMER:
      return [{ href: "/(app)/bills", label: "My bills", icon: "receipt" }];
    default:
      return [{ href: "/(app)/tasks", label: "Tasks", icon: "clipboard" }];
  }
}
