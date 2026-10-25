import { getAuthUserId } from "@convex-dev/auth/server";
import type { QueryCtx, MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ROLES, type Role } from "./schema";

export type AppUser = Doc<"users">;

/** Temporary credentials may authenticate only to complete password rotation. */
export function assertPasswordReady(user: Pick<AppUser, "mustChangePassword">): void {
  if (user.mustChangePassword) {
    throw new Error("Password change required before accessing the workspace");
  }
}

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
  assertPasswordReady(user);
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
  // User role is optional for auth/bootstrap compatibility, but an account
  // without an assigned role must never fall through to staff-only branches
  // in tenant-scoped handlers.
  if (!user.role || (!isStaffRole(user.role) && user.role !== ROLES.CUSTOMER)) {
    throw new Error("Forbidden: account has no recognized role");
  }
  const tenantId = user.role === ROLES.PLATFORM_ADMIN && overrideTenantId
    ? overrideTenantId
    : user.tenantId ?? null;
  if (tenantId) {
    const tenant = await ctx.db.get(tenantId);
    if (!tenant) {
      throw new Error("Workspace not found");
    }
    if (tenant.deletionStartedAt !== undefined) {
      throw new Error("This workspace is being permanently deleted. Access is disabled.");
    }
    if (tenant.archived && user.role !== ROLES.PLATFORM_ADMIN) {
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
  assertPasswordReady(user);
  if (!user.tenantId) return;
  const tenant = await ctx.db.get(user.tenantId);
  if (!tenant) {
    throw new Error("Workspace not found");
  }
  if (tenant.deletionStartedAt !== undefined) {
    throw new Error("This workspace is being permanently deleted. Access is disabled.");
  }
  if (user.role === ROLES.PLATFORM_ADMIN) return;
  if (tenant.archived) {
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

/** Throws unless the user is an office operator or administrator. */
export function canManageClients(user: AppUser): void {
  requireRole(user, [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the user is an office operator or administrator. */
export function canManageExpenses(user: AppUser): void {
  requireRole(user, [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the user is a field operator or administrator. */
export function canRecordReadings(user: AppUser): void {
  requireRole(user, [ROLES.FIELD_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Staff roles routed to the Readings, worksheet, and switch-history screens. */
export function canViewReadings(user: AppUser): void {
  requireRole(user, [
    ROLES.OFFICE_OPERATOR,
    ROLES.FIELD_OPERATOR,
    ROLES.TENANT_ADMIN,
    ROLES.PLATFORM_ADMIN,
  ]);
}

/** Throws unless the user is a collector or administrator. */
export function canCollect(user: AppUser): void {
  requireRole(user, [ROLES.COLLECTOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the user is a tenant or platform administrator. */
export function canApprovePayments(user: AppUser): void {
  requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the user is a tenant or platform administrator. */
export function canManageSettings(user: AppUser): void {
  requireRole(user, [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the user manages network records. */
export function canManageNetwork(user: AppUser): void {
  requireRole(user, [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN]);
}

/** Throws unless the caller has a routed role for tenant network/topology reads. */
export function canViewNetwork(user: AppUser): void {
  requireRole(user, [
    ROLES.FIELD_OPERATOR,
    ROLES.OFFICE_OPERATOR,
    ROLES.TENANT_ADMIN,
    ROLES.PLATFORM_ADMIN,
  ]);
}

/**
 * Field operators may REPORT device state: a cabinet's operational status
 * (their daily task — "the fuse box is down") without editing the record
 * itself. Administrators and office operators manage everything.
 */
export function canReportCabinetStatus(user: AppUser): void {
  requireRole(user, [
    ROLES.FIELD_OPERATOR,
    ROLES.OFFICE_OPERATOR,
    ROLES.TENANT_ADMIN,
    ROLES.PLATFORM_ADMIN,
  ]);
}
