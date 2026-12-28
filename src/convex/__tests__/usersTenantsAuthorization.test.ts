import { describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import {
  list as listUsers,
  listPage as listUsersPage,
  me,
  createTenant,
  setActiveTenant,
  setActiveTenantInternal,
} from "../users";
import {
  getForPlatform,
  list as listTenants,
  listPage as listTenantPage,
} from "../tenants";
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
    events: [],
  };
  let nextEventId = 0;
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const row = { _id: `${table}-${++nextEventId}`, ...value };
    (tables[table] ??= []).push(row);
    return row._id;
  });
  const get = vi.fn(async (id: string) =>
    Object.values(tables).flat().find((row) => row._id === id) ?? null,
  );
  const patch = vi.fn(async (id: string, value: Record<string, unknown>) => {
    const row = Object.values(tables).flat().find((item) => item._id === id);
    if (!row) throw new Error("not found");
    Object.assign(row, value);
  });
  let paginationCall: { numItems: number; cursor: string | null } | undefined;
  const query = vi.fn((table: string) => {
    let rows = [...(tables[table] ?? [])];
    const cursor = {
      withIndex: (_index: string, select?: (q: unknown) => unknown) => {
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
        select?.(q);
        return cursor;
      },
      order: () => cursor,
      take: async (count: number) => rows.slice(0, count),
      paginate: async ({ numItems, cursor: pageCursor }: { numItems: number; cursor: string | null }) => {
        paginationCall = { numItems, cursor: pageCursor };
        const start = pageCursor ? Number(pageCursor) : 0;
        const end = Math.min(start + numItems, rows.length);
        return {
          page: rows.slice(start, end),
          isDone: end >= rows.length,
          continueCursor: String(end),
        };
      },
      collect: async () => rows,
    };
    return cursor;
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: { get, insert, patch, query },
  };
  return { ctx, tables, get, insert, patch, query, getPaginationCall: () => paginationCall };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown> = {}) {
  return (fn as unknown as Handler)._handler(ctx, args);
}

describe("user and tenant administration authorization", () => {
  it("paginates tenant directory with a bounded page size for platform admins", async () => {
    const { ctx, query, getPaginationCall } = fixture("platform_admin", undefined);

    const result = await invoke(listTenantPage, ctx, {
      paginationOpts: { numItems: 1_000, cursor: null },
    }) as { page: Row[]; isDone: boolean };

    expect(result.page.map((row) => row._id)).toEqual(["tenant-a", "tenant-b"]);
    expect(query).toHaveBeenCalledWith("tenants");
    expect(getPaginationCall()).toEqual({ numItems: 50, cursor: null });
  });

  it("does not return tenant directory rows to tenant administrators", async () => {
    const { ctx } = fixture("tenant_admin");

    await expect(invoke(listTenantPage, ctx, {
      paginationOpts: { numItems: 50, cursor: null },
    })).resolves.toEqual({ page: [], isDone: true, continueCursor: "" });
  });

  it("keeps tenant-admin user listings in the caller tenant despite a foreign tenantId argument", async () => {
    const { ctx } = fixture("tenant_admin");

    const rows = await invoke(listUsers, ctx, { tenantId: "tenant-b" }) as Array<{ _id: string }>;

    expect(rows.map((row) => row._id).sort()).toEqual(["user-a", "user-a2"]);
  });

  it("fails closed for a tenant admin with no assigned tenant instead of listing globally", async () => {
    const { ctx, query, tables } = fixture("tenant_admin");
    delete tables.users[0]?.tenantId;

    await expect(invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 50, cursor: null },
    })).rejects.toThrow(/No tenant assigned/);
    expect(query).not.toHaveBeenCalled();
  });

  it("lets platform admins explicitly scope the directory to a selected tenant", async () => {
    const { ctx } = fixture("platform_admin", undefined);

    const rows = await invoke(listUsers, ctx, { tenantId: "tenant-b" }) as Array<{ _id: string }>;

    expect(rows.map((row) => row._id)).toEqual(["user-b"]);
  });

  it("blocks explicit platform-admin user-directory reads for tenants locked for deletion", async () => {
    for (const callerTenantId of [undefined, "tenant-a"]) {
      const { ctx, tables, query } = fixture("platform_admin", callerTenantId);
      const deletingTenant = tables.tenants.find((tenant) => tenant._id === "tenant-b");
      if (!deletingTenant) throw new Error("Expected selected tenant fixture");
      deletingTenant.deletionStartedAt = 123;

      await expect(invoke(listUsers, ctx, { tenantId: "tenant-b" }))
        .rejects.toThrow(/permanently deleted/);
      await expect(invoke(listUsersPage, ctx, {
        paginationOpts: { numItems: 25, cursor: null },
        tenantId: "tenant-b",
      })).rejects.toThrow(/permanently deleted/);
      expect(query).not.toHaveBeenCalled();
    }
  });

  it("preserves platform-admin directory access to archived tenants that are not being deleted", async () => {
    const { ctx, tables } = fixture("platform_admin", "tenant-a");
    const archivedTenant = tables.tenants.find((tenant) => tenant._id === "tenant-b");
    if (!archivedTenant) throw new Error("Expected selected tenant fixture");
    archivedTenant.archived = true;

    await expect(invoke(listUsers, ctx, { tenantId: "tenant-b" }))
      .resolves.toEqual([expect.objectContaining({ _id: "user-b" })]);
  });

  it("pages tenant users with a bounded page and excludes platform workspace contexts", async () => {
    const { ctx, tables } = fixture("tenant_admin");
    for (let index = 0; index < 60; index++) {
      tables.users.push({
        _id: `member-${index}`,
        role: "customer",
        tenantId: "tenant-a",
        phone: `+10000001${String(index).padStart(2, "0")}`,
      });
    }

    const first = await invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 200, cursor: null },
      tenantId: "tenant-b",
    }) as { page: Array<{ _id: string; tenantId: string | null; tenantName: string | null; role: string }>; isDone: boolean; continueCursor: string };
    expect(first.page).toHaveLength(49);
    expect(first.page.every((user) => user.tenantId === "tenant-a" && user.role !== "platform_admin")).toBe(true);
    expect(first.page.every((user) => user.tenantName === "Tenant A")).toBe(true);
    expect(first.isDone).toBe(false);

    const second = await invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
      tenantId: "tenant-b",
    }) as { page: Array<{ _id: string; tenantId: string | null }>; isDone: boolean };
    expect(second.page).toHaveLength(13);
    expect(second.page.every((user) => user.tenantId === "tenant-a")).toBe(true);
    expect(second.isDone).toBe(true);
  });

  it("keeps platform overview pagination global when no workspace is selected", async () => {
    const { ctx, tables } = fixture("platform_admin", undefined);
    delete tables.users[0]?.tenantId;
    const result = await invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 200, cursor: null },
    }) as { page: Array<{ _id: string }>; isDone: boolean };
    expect(result.page.map((user) => user._id)).toEqual([
      "user-a", "user-a2", "platform-context", "user-b",
    ]);
    expect(result.isDone).toBe(true);
  });

  it("fails closed for legacy one-shot user lists above the compatibility cap", async () => {
    const { ctx, tables } = fixture("tenant_admin");
    for (let index = 0; index < 1_001; index++) {
      tables.users.push({ _id: `large-${index}`, role: "customer", tenantId: "tenant-a" });
    }
    await expect(invoke(listUsers, ctx)).rejects.toThrow(/one-shot limit/);
  });

  it("denies non-admin roles from querying the user directory before the directory read", async () => {
    const { ctx, query } = fixture("office_operator");

    await expect(invoke(listUsers, ctx)).rejects.toThrow(/admins only/);
    await expect(invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/admins only/);
    expect(query).not.toHaveBeenCalled();
  });

  it("exposes tenant enumeration only to platform admins", async () => {
    const platform = fixture("platform_admin", undefined);
    const member = fixture("tenant_admin");

    await expect(invoke(listTenants, platform.ctx)).resolves.toHaveLength(2);
    await expect(invoke(listTenants, member.ctx)).resolves.toEqual([]);
    expect(member.query).not.toHaveBeenCalled();
  });

  it("limits arbitrary tenant label lookup to platform admins", async () => {
    const platform = fixture("platform_admin", undefined);
    const member = fixture("tenant_admin");

    await expect(invoke(getForPlatform, platform.ctx, { tenantId: "tenant-b" }))
      .resolves.toEqual({ _id: "tenant-b", name: "Tenant B" });
    await expect(invoke(getForPlatform, member.ctx, { tenantId: "tenant-b" }))
      .rejects.toThrow(/platform admins only/);
    expect(member.get).not.toHaveBeenCalledWith("tenant-b");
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
    expect(platform.tables.events).toMatchObject([{
      type: "tenant.archived",
      tenantId: "tenant-b",
      actorId: "user-a",
      entityId: "tenant-b",
    }]);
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

  it("prevents selecting a tenant after irreversible deletion has started", async () => {
    const { ctx, tables, patch } = fixture("platform_admin", undefined);
    const deletingTenant = tables.tenants.find((tenant) => tenant._id === "tenant-b");
    if (!deletingTenant) throw new Error("Expected tenant fixture");
    deletingTenant.deletionStartedAt = 123;

    await expect(invoke(setActiveTenantInternal, ctx, {
      userId: "user-a",
      tenantId: "tenant-b",
    })).rejects.toThrow(/permanently deleted/);
    expect(patch).not.toHaveBeenCalled();
  });

  it.each(["deleting", "missing"])("reports an unavailable %s platform workspace for recovery", async (state) => {
    const { ctx, tables } = fixture("platform_admin", "tenant-a");
    if (state === "deleting") {
      tables.tenants[0].deletionStartedAt = 123;
    } else {
      tables.tenants.shift();
    }

    await expect(invoke(me, ctx)).resolves.toMatchObject({
      tenantId: "tenant-a",
      activeWorkspaceUnavailable: true,
    });
    await expect(invoke(listUsersPage, ctx, {
      paginationOpts: { numItems: 25, cursor: null },
    })).rejects.toThrow(/permanently deleted|Workspace not found/);

    await invoke(setActiveTenantInternal, ctx, { userId: "user-a" });
    await expect(invoke(me, ctx)).resolves.toMatchObject({ tenantId: undefined });
    await expect(invoke(listTenants, ctx)).resolves.toBeInstanceOf(Array);
  });
});
