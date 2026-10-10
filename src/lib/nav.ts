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

export type NavItem = {
  to: string;
  label: string;
  icon: string;
  roles: Role[];
};

/** Role-aware navigation model. Platform admin sees everything. */
export const NAV_ITEMS: NavItem[] = [
  {
    to: "/app",
    label: "Overview",
    icon: "LayoutDashboard",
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
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/network",
    label: "TV Cables & Switches",
    icon: "Cable",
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
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.FIELD_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/uploads",
    label: "AI Meter Photos",
    icon: "Sparkles",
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
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.COLLECTOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/expenses",
    label: "Expenses",
    icon: "Wallet",
    roles: [
      ROLES.TENANT_ADMIN,
      ROLES.OFFICE_OPERATOR,
      ROLES.PLATFORM_ADMIN,
    ],
  },
  {
    to: "/app/tasks",
    label: "Tasks",
    icon: "KanbanSquare",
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
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/history",
    label: "History",
    icon: "History",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/jobs",
    label: "Cron Jobs",
    icon: "Timer",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/users",
    label: "Users",
    icon: "UserCog",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    // Platform-console only: tenant list, archive + full deletion. The route
    // guard in main.tsx is also platform_admin-only; other roles never see
    // this item and get /403 on direct navigation.
    to: "/app/tenants",
    label: "Tenants",
    icon: "Building",
    roles: [ROLES.PLATFORM_ADMIN],
  },
  {
    to: "/app/settings",
    label: "Settings",
    icon: "Settings",
    roles: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
];

export function navItemsForRole(role: Role | undefined): NavItem[] {
  if (!role) return [];
  return NAV_ITEMS.filter((i) => i.roles.includes(role));
}
