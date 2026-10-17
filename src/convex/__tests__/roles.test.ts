import { describe, expect, it, vi } from "vitest";
import {
  canApprovePayments,
  canCollect,
  canManageClients,
  canManageExpenses,
  canManageNetwork,
  canManageSettings,
  canRecordReadings,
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
});
