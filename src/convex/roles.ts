import { getAuthUserId } from "@convex-dev/auth/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ROLES, type Role } from "./schema";

export type AppUser = Doc<"users">;

export async function getCurrentUser(
  ctx: QueryCtx | MutationCtx,
): Promise<AppUser | null> {
  const userId = await getAuthUserId(ctx);
  if (userId === null) return null;
  return await ctx.db.get(userId);
}

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<AppUser> {
  const user = await getCurrentUser(ctx);
  if (!user) throw new Error("Not authenticated");
  return user;
}

/** Staff roles that operate inside a tenant workspace. */
const STAFF_ROLES: Role[] = [
  ROLES.PLATFORM_ADMIN,
  ROLES.TENANT_ADMIN,
  ROLES.OFFICE_OPERATOR,
  ROLES.FIELD_OPERATOR,
  ROLES.COLLECTOR,
];

export function isStaffRole(role: Role | undefined): boolean {
  return !!role && STAFF_ROLES.includes(role);
}

/**
 * Resolve the tenant scope for the current request.
 * - Staff: their own tenant, or (platform admin only) any tenant they pass.
 * - Customers: always their linked client's tenant.
 *
 * ARCHIVED TENANTS: staff/customers of an archived tenant are blocked from
 * every tenant-scoped read/write (this function is the gate all app queries
 * and mutations pass through). Platform admins are exempt — they are the
 * ones managing the archive toggle and may still operate the workspace.
 */
export async function requireTenantId(
  ctx: QueryCtx | MutationCtx,
  overrideTenantId?: Id<"tenants"> | null,
): Promise<{ user: AppUser; tenantId: Id<"tenants"> | null }> {
  const user = await requireUser(ctx);
  if (overrideTenantId && user.role === ROLES.PLATFORM_ADMIN) {
    return { user, tenantId: overrideTenantId };
  }
  const tenantId = user.tenantId ?? null;
  if (tenantId && user.role !== ROLES.PLATFORM_ADMIN) {
    const tenant = await ctx.db.get(tenantId);
    if (tenant?.archived) {
      throw new Error(
        "This workspace has been archived by the platform administrator. Access is disabled.",
      );
    }
  }
  return { user, tenantId };
}

/**
 * Throw when the caller is a non-platform-admin member of an archived tenant.
 * For functions that authenticate with their own checks (admin-role gates,
 * storage upload URLs) instead of requireTenantId — archive must still block
 * them. Platform admins are exempt: they manage the archive toggle.
 */
export async function assertTenantActive(ctx: QueryCtx | MutationCtx, user: AppUser): Promise<void> {
  if (user.role === ROLES.PLATFORM_ADMIN || !user.tenantId) return;
  const tenant = await ctx.db.get(user.tenantId);
  if (tenant?.archived) {
    throw new Error(
      "This workspace has been archived by the platform administrator. Access is disabled.",
    );
  }
}

export function requireRole(
  user: AppUser,
  allowed: Role[],
): void {
  if (!user.role || !allowed.includes(user.role)) {
    throw new Error(
      `Forbidden: requires one of [${allowed.join(", ")}] (you are ${user.role ?? "unassigned"})`,
    );
  }
}

/** Throws unless the caller is staff of the given tenant (or platform admin). */
export async function requireStaff(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
): Promise<AppUser> {
  const { user, tenantId: effective } = await requireTenantId(ctx);
  if (!effective || effective !== tenantId) throw new Error("Forbidden: wrong tenant");
  requireRole(user, STAFF_ROLES);
  return user;
}

export async function requireTenantAdmin(
  ctx: QueryCtx | MutationCtx,
): Promise<{ user: AppUser; tenantId: Id<"tenants"> }> {
  const { user, tenantId } = await requireTenantId(ctx);
  requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
  if (!tenantId) throw new Error("No tenant assigned to this account");
  return { user, tenantId };
}

/** Office operator (or admin): manages client accounts. */
export function canManageClients(user: AppUser): boolean {
  return (
    user.role === ROLES.OFFICE_OPERATOR ||
    user.role === ROLES.TENANT_ADMIN ||
    user.role === ROLES.PLATFORM_ADMIN
  );
}

/** Office operator (or admin): records tenant expenses (bookkeeping). */
export function canManageExpenses(user: AppUser): boolean {
  return (
    user.role === ROLES.OFFICE_OPERATOR ||
    user.role === ROLES.TENANT_ADMIN ||
    user.role === ROLES.PLATFORM_ADMIN
  );
}

/** Field operator (or admin): records readings. */
export function canRecordReadings(user: AppUser): boolean {
  return (
    user.role === ROLES.FIELD_OPERATOR ||
    user.role === ROLES.TENANT_ADMIN ||
    user.role === ROLES.PLATFORM_ADMIN
  );
}

/** Collector (or admin): records payments. */
export function canCollect(user: AppUser): boolean {
  return (
    user.role === ROLES.COLLECTOR ||
    user.role === ROLES.TENANT_ADMIN ||
    user.role === ROLES.PLATFORM_ADMIN
  );
}

/** Tenant admin (or platform admin): approves payments, edits settings. */
export function canApprovePayments(user: AppUser): boolean {
  return user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
}

export function canManageSettings(user: AppUser): boolean {
  return user.role === ROLES.TENANT_ADMIN || user.role === ROLES.PLATFORM_ADMIN;
}

export function canManageNetwork(user: AppUser): boolean {
  return (
    user.role === ROLES.TENANT_ADMIN ||
    user.role === ROLES.PLATFORM_ADMIN ||
    user.role === ROLES.OFFICE_OPERATOR
  );
}
