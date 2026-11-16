import { ROLES } from "@/convex/schema";
import type { Role } from "@/convex/schema";

export const ROLE_LABELS: Record<Role, string> = {
  platform_admin: "Platform Admin",
  tenant_admin: "Tenant Admin",
  office_operator: "Office Operator",
  field_operator: "Field Operator",
  collector: "Collector",
  customer: "Customer",
};

/** Avoid showing the same label twice when an account name equals its role. */
export function hasDistinctRoleLabel(
  identityLabel: string,
  roleLabel: string,
  canonicalRoleLabel: string = roleLabel,
): boolean {
  const identity = identityLabel.trim().toLowerCase();
  return (
    identity !== roleLabel.trim().toLowerCase() &&
    identity !== canonicalRoleLabel.trim().toLowerCase()
  );
}

/** Show role context only when it adds information beyond the account name. */
export function shouldShowRoleBadge(
  role: Role | undefined,
  identityLabel: string,
  roleLabel: string,
  canonicalRoleLabel: string = roleLabel,
): boolean {
  return Boolean(role) &&
    hasDistinctRoleLabel(identityLabel, roleLabel, canonicalRoleLabel);
}

export type NavItem = {
  to: string;
  label: string;
  icon: string;
  section: NavSectionKey;
  roles: Role[];
};

export const NAV_SECTIONS = [
  { key: "workspace", label: "Workspace" },
  { key: "infrastructure", label: "Infrastructure" },
  { key: "billing", label: "Billing" },
  { key: "operations", label: "Operations" },
  { key: "insights", label: "Insights" },
  { key: "administration", label: "Administration" },
] as const;

export type NavSectionKey = (typeof NAV_SECTIONS)[number]["key"];

/** Role-aware navigation model. Platform admin sees everything. */
export const NAV_ITEMS: NavItem[] = [
  {
    to: "/app",
    label: "Overview",
    icon: "LayoutDashboard",
    section: "workspace",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.COLLECTOR,
      ROLES.PLATFORM_ADMIN,
      ROLES.CUSTOMER,
    ],
  },
  {
    to: "/app/cabinets",
    label: "Cabinets",
    icon: "Boxes",
    section: "infrastructure",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/clients",
    label: "Clients",
    icon: "Users",
    section: "infrastructure",
    roles: [ROLES.TENANT_ADMIN, ROLES.OFFICE_OPERATOR, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/network",
    label: "TV Cables & Switches",
    icon: "Cable",
    section: "infrastructure",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/map",
    label: "Network Map",
    icon: "Map",
    section: "infrastructure",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/readings",
    label: "Readings",
    icon: "Gauge",
    section: "infrastructure",
    roles: [ROLES.TENANT_ADMIN, ROLES.OFFICE_OPERATOR, ROLES.FIELD_OPERATOR, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/uploads",
    label: "AI Meter Photos",
    icon: "Sparkles",
    section: "infrastructure",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/bills",
    label: "Bills",
    icon: "ReceiptText",
    section: "billing",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.COLLECTOR,
      ROLES.PLATFORM_ADMIN,
      ROLES.CUSTOMER,
    ],
  },
  {
    to: "/app/collections",
    label: "Collections",
    icon: "HandCoins",
    section: "billing",
    roles: [ROLES.TENANT_ADMIN, ROLES.COLLECTOR, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/expenses",
    label: "Expenses",
    icon: "Wallet",
    section: "billing",
    roles: [ROLES.TENANT_ADMIN, ROLES.OFFICE_OPERATOR, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/tasks",
    label: "Tasks",
    icon: "KanbanSquare",
    section: "operations",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.FIELD_OPERATOR,
      ROLES.COLLECTOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/analyst",
    label: "AI Analyst",
    icon: "Bot",
    section: "insights",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/history",
    label: "History",
    icon: "History",
    section: "insights",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/jobs",
    label: "Cron Jobs",
    icon: "Timer",
    section: "administration",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/users",
    label: "Users",
    icon: "UserCog",
    section: "administration",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    // Platform-console only: tenant list, archive + full deletion. The route
    // guard in main.tsx is also platform_admin-only; other roles never see
    // this item and get /403 on direct navigation.
    to: "/app/tenants",
    label: "Tenants",
    icon: "Building",
    section: "administration",
    roles: [ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/settings",
    label: "Settings",
    icon: "Settings",
    section: "administration",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
];

export function navItemsForRole(role: Role | undefined): NavItem[] {
  if (!role) return [];
  return NAV_ITEMS.filter((i) => i.roles.includes(role));
}

/** Role-filtered menu sections; empty sections are omitted from the UI. */
export function navSectionsForRole(role: Role | undefined) {
  const items = navItemsForRole(role);
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: items.filter((item) => item.section === section.key),
  })).filter((section) => section.items.length > 0);
}
