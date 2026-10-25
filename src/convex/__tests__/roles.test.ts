import { describe, expect, it, vi } from "vitest";
import {
  canApprovePayments,
  canCollect,
  canManageClients,
  canManageExpenses,
  canManageNetwork,
  canManageSettings,
  canRecordReadings,
  assertTenantActive,
  requireTenantId,
  type AppUser,
} from "../roles";
import { ROLES, type Role } from "../schema";

const userWithRole = (role: Role | undefined): AppUser => ({ role }) as AppUser;

const guards = [
  {
    name: "client management",
    guard: canManageClients,
    allowed: [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "expense management",
    guard: canManageExpenses,
    allowed: [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "reading recording",
    guard: canRecordReadings,
    allowed: [ROLES.FIELD_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "payment collection",
    guard: canCollect,
    allowed: [ROLES.COLLECTOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "payment approval",
    guard: canApprovePayments,
    allowed: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "settings management",
    guard: canManageSettings,
    allowed: [ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
  {
    name: "network management",
    guard: canManageNetwork,
    allowed: [ROLES.OFFICE_OPERATOR, ROLES.TENANT_ADMIN, ROLES.PLATFORM_ADMIN],
  },
] as const;

describe("role authorization guards", () => {
  for (const { name, guard, allowed } of guards) {
    it(`permits the intended roles to perform ${name}`, () => {
      for (const role of allowed) {
        expect(() => guard(userWithRole(role))).not.toThrow();
      }
    });

    it(`rejects customer and unassigned users from ${name}`, () => {
      for (const role of [ROLES.CUSTOMER, undefined]) {
        expect(() => guard(userWithRole(role))).toThrow(/^Forbidden:/);
      }
    });
  }
});

describe("tenant scope requires an assigned role", () => {
  it("rejects a signed-in legacy account with no role before tenant data access", async () => {
    const user = { _id: "user-a", tenantId: "tenant-a" };
    const dbGet = vi.fn(async (id: string) => (id === "user-a" ? user : null));
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never)).rejects.toThrow(/no recognized role/);
    expect(dbGet).toHaveBeenCalledTimes(1);
  });

  it("rejects an unrecognized non-empty role before tenant data access", async () => {
    const user = { _id: "user-a", role: "legacy_unknown", tenantId: "tenant-a" };
    const dbGet = vi.fn(async (id: string) => id === "user-a" ? user : { _id: "tenant-a", archived: false });
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never)).rejects.toThrow(/no recognized role/);
    expect(dbGet).toHaveBeenCalledTimes(1);
  });

  it("rejects ordinary tenant access until a temporary password is changed", async () => {
    const user = { _id: "user-a", role: ROLES.TENANT_ADMIN, tenantId: "tenant-a", mustChangePassword: true };
    const dbGet = vi.fn(async (id: string) => id === "user-a" ? user : { _id: "tenant-a", archived: false });
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never)).rejects.toThrow(/Password change required/);
    expect(dbGet).toHaveBeenCalledTimes(1);
  });

  it("blocks platform-admin workspace context while that tenant is being deleted", async () => {
    const user = { _id: "user-a", role: ROLES.PLATFORM_ADMIN, tenantId: "tenant-a" };
    const dbGet = vi.fn(async (id: string) => id === "user-a"
      ? user
      : { _id: "tenant-a", archived: true, deletionStartedAt: 123 });
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never)).rejects.toThrow(/permanently deleted/);
  });

  it("blocks an explicit platform-admin tenant override while that tenant is being deleted", async () => {
    const user = { _id: "user-a", role: ROLES.PLATFORM_ADMIN };
    const dbGet = vi.fn(async (id: string) => id === "user-a"
      ? user
      : { _id: "tenant-a", archived: true, deletionStartedAt: 123 });
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never, "tenant-a" as never)).rejects.toThrow(/permanently deleted/);
  });

  it("fails closed when a user's assigned workspace row is missing", async () => {
    const user = { _id: "user-a", role: ROLES.TENANT_ADMIN, tenantId: "tenant-missing" };
    const dbGet = vi.fn(async (id: string) => id === "user-a" ? user : null);
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never)).rejects.toThrow(/Workspace not found/);
    expect(dbGet).toHaveBeenCalledTimes(2);
  });

  it("fails closed for a missing explicit platform-admin workspace override", async () => {
    const user = { _id: "user-a", role: ROLES.PLATFORM_ADMIN };
    const dbGet = vi.fn(async (id: string) => id === "user-a" ? user : null);
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: dbGet },
    };

    await expect(requireTenantId(ctx as never, "tenant-missing" as never))
      .rejects.toThrow(/Workspace not found/);
  });

  it("fails closed when admin actions resolve an orphaned tenant assignment", async () => {
    const user = { _id: "user-a", role: ROLES.TENANT_ADMIN, tenantId: "tenant-missing" } as AppUser;
    const ctx = { db: { get: vi.fn(async () => null) } };

    await expect(assertTenantActive(ctx as never, user)).rejects.toThrow(/Workspace not found/);
  });

  it("preserves tenantless platform-admin overview scope", async () => {
    const user = { _id: "user-a", role: ROLES.PLATFORM_ADMIN };
    const ctx = {
      auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
      db: { get: vi.fn(async () => user) },
    };

    await expect(requireTenantId(ctx as never)).resolves.toMatchObject({ tenantId: null });
  });
});
