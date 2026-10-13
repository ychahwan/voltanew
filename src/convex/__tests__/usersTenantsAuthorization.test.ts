import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { list as listUsers, createTenant, setActiveTenant } from "../users";
import { list as listTenants } from "../tenants";
import { setArchived } from "../tenantAdmin";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};
type Row = Record<string, unknown> & { _id: string };

function fixture(role = "tenant_admin", callerTenantId: string | undefined = "tenant-a") {
  const tables: Record<string, Row[]> = {
    users: [
      { _id: "user-a", role, tenantId: callerTenantId, name: "Caller", phone: "+10000000001" },
      { _id: "user-a2", role: "office_operator", tenantId: "tenant-a", name: "Office", phone: "+10000000002" },
      { _id: "platform-context", role: "platform_admin", tenantId: "tenant-a", name: "Platform", phone: "+10000000003" },
      { _id: "user-b", role: "tenant_admin", tenantId: "tenant-b", name: "Other tenant", phone: "+10000000004" },
    ],
    tenants: [
      { _id: "tenant-a", name: "Tenant A", archived: false },
      { _id: "tenant-b", name: "Tenant B", archived: false },
    ],
  };
  const get = vi.fn(async (id: string) =>
    Object.values(tables).flat().find((row) => row._id === id) ?? null,
  );
  const patch = vi.fn(async (id: string, value: Record<string, unknown>) => {
    const row = Object.values(tables).flat().find((item) => item._id === id);
    if (!row) throw new Error("not found");
    Object.assign(row, value);
  });
  const query = vi.fn((table: string) => {
    let rows = [...(tables[table] ?? [])];
    const cursor = {
      withIndex: (_index: string, select: (q: unknown) => unknown) => {
        const q = {
          eq: (field: string, value: unknown) => {
            rows = rows.filter((row) => row[field] === value);
            return q;
          },
          gte: (field: string, value: string) => {
            rows = rows.filter((row) => typeof row[field] === "string" && row[field] >= value);
            return q;
          },
        };
        select(q);
        return cursor;
      },
      collect: async () => rows,
    };
    return cursor;
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: { get, patch, query },
  };
  return { ctx, tables, get, patch, query };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) {
  return (fn as unknown as Handler)._handler(ctx, args);
}

describe("user and tenant administration authorization", () => {
  it("keeps tenant-admin user listings in the caller tenant despite a foreign tenantId argument", async () => {
    const { ctx } = fixture("tenant_admin");

    const rows = await invoke(listUsers, ctx, { tenantId: "tenant-b" }) as Array<{ _id: string }>;

    expect(rows.map((row) => row._id).sort()).toEqual(["user-a", "user-a2"]);
  });

  it("lets platform admins explicitly scope the directory to a selected tenant", async () => {
    const { ctx } = fixture("platform_admin", undefined);

    const rows = await invoke(listUsers, ctx, { tenantId: "tenant-b" }) as Array<{ _id: string }>;

    expect(rows.map((row) => row._id)).toEqual(["user-b"]);
  });

  it("denies non-admin roles from querying the user directory before the directory read", async () => {
    const { ctx, query } = fixture("office_operator");

    await expect(invoke(listUsers, ctx)).rejects.toThrow(/admins only/);
    expect(query).not.toHaveBeenCalled();
  });

  it("exposes tenant enumeration only to platform admins", async () => {
    const platform = fixture("platform_admin", undefined);
    const member = fixture("tenant_admin");

    await expect(invoke(listTenants, platform.ctx)).resolves.toHaveLength(2);
    await expect(invoke(listTenants, member.ctx)).resolves.toEqual([]);
    expect(member.query).not.toHaveBeenCalled();
  });

  it("restricts archive controls to platform admins and preserves the target on denial", async () => {
    const member = fixture("tenant_admin");
    await expect(invoke(setArchived, member.ctx, {
      tenantId: "tenant-b",
      archived: true,
    })).rejects.toThrow(/platform admins only/);
    expect(member.patch).not.toHaveBeenCalled();
    expect(member.tables.tenants.find((tenant) => tenant._id === "tenant-b")?.archived).toBe(false);

    const platform = fixture("platform_admin", undefined);
    await invoke(setArchived, platform.ctx, { tenantId: "tenant-b", archived: true });
    expect(platform.tables.tenants.find((tenant) => tenant._id === "tenant-b")?.archived).toBe(true);
  });

  it("prevents tenant admins from creating tenants or changing platform workspace context", async () => {
    const { ctx } = fixture("tenant_admin");
    const queried: string[] = [];
    const runMutation = vi.fn(async () => undefined);
    const actionCtx = {
      ...ctx,
      runQuery: async (ref: Parameters<typeof getFunctionName>[0]) => {
        queried.push(getFunctionName(ref));
        return { _id: "user-a", role: "tenant_admin", tenantId: "tenant-a" };
      },
      runMutation,
    };

    await expect(invoke(createTenant, actionCtx, {
      name: "New tenant",
      adminName: "Admin",
      adminPhone: "+10000000005",
      adminPassword: "temporary-password",
    })).rejects.toThrow(/only platform admins/);
    await expect(invoke(setActiveTenant, actionCtx, { tenantId: "tenant-b" }))
      .rejects.toThrow(/Only platform admins/);

    expect(queried).toEqual(["users:meInternal", "users:meInternal"]);
    expect(runMutation).not.toHaveBeenCalled();
  });
});
