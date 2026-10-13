import { describe, expect, it } from "vitest";
import { linkUser } from "../clients";

type Row = Record<string, unknown> & { _id: string };

function fixture(
  targetRole = "customer",
  linkedClientId?: string,
  targetTenantId = "tenant-a",
  callerRole = "office_operator",
) {
  const tables: Record<string, Row[]> = {
    users: [
      { _id: "operator", role: callerRole, tenantId: "tenant-a" },
      { _id: "portal-user", role: targetRole, tenantId: targetTenantId, phone: "+96131234567" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [
      { _id: "client-target", tenantId: "tenant-a", code: "CL-2" },
      ...(linkedClientId
        ? [{ _id: linkedClientId, tenantId: "tenant-a", userId: "portal-user", code: "CL-1" }]
        : []),
    ],
    events: [],
  };

  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "operator" }) },
    db: {
      get: async (id: string) =>
        Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                rows = rows.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          unique: async () => rows[0] ?? null,
          first: async () => rows[0] ?? null,
        };
        return cursor;
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error("not found");
        Object.assign(row, patch);
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const row = { ...value, _id: `${table}-${tables[table].length}` };
        tables[table].push(row);
        return row._id;
      },
    },
  };
  return { ctx, tables };
}

async function invoke(ctx: unknown) {
  const handler = linkUser as unknown as {
    _handler: (context: unknown, args: { id: "client-target"; phone: string }) => Promise<void>;
  };
  await handler._handler(ctx, { id: "client-target", phone: "+961 3 123 4567" });
}

describe("client portal linking authorization", () => {
  it.each(["tenant_admin", "field_operator", "collector", "office_operator"])(
    "does not downgrade a %s account to customer",
    async (targetRole) => {
      const { ctx, tables } = fixture(targetRole);
      await expect(invoke(ctx)).rejects.toThrow(/Only customer accounts/);
      expect(tables.users[1].role).toBe(targetRole);
      expect(tables.clients[0].userId).toBeUndefined();
    },
  );

  it("does not link a customer account already associated with another client", async () => {
    const { ctx, tables } = fixture("customer", "client-existing");
    await expect(invoke(ctx)).rejects.toThrow(/already linked to another client/);
    expect(tables.clients.find((client) => client._id === "client-target")?.userId).toBeUndefined();
    expect(tables.clients.find((client) => client._id === "client-existing")?.userId).toBe("portal-user");
  });

  it("does not move a portal account from another tenant", async () => {
    const { ctx, tables } = fixture("customer", undefined, "tenant-b");
    await expect(invoke(ctx)).rejects.toThrow(/another workspace/);
    expect(tables.users[1].tenantId).toBe("tenant-b");
    expect(tables.clients[0].userId).toBeUndefined();
  });

  it("does not let a field operator link portal accounts", async () => {
    const { ctx, tables } = fixture("customer", undefined, "tenant-a", "field_operator");
    await expect(invoke(ctx)).rejects.toThrow(/Forbidden/);
    expect(tables.clients[0].userId).toBeUndefined();
  });

  it("links an unassigned customer account without changing its role", async () => {
    const { ctx, tables } = fixture();
    await invoke(ctx);
    expect(tables.users[1].role).toBe("customer");
    expect(tables.clients[0].userId).toBe("portal-user");
    expect(tables.events).toHaveLength(1);
  });
});
