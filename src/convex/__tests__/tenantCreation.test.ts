import { describe, expect, it, vi } from "vitest";
import { createForAdminInternal } from "../tenants";

type Handler = {
  _handler: (ctx: unknown, args: { name: string; actorId: string }) => Promise<unknown>;
};
type Row = Record<string, unknown> & { _id: string };

function fixture(existingNames: string[] = []) {
  const tenants: Row[] = existingNames.map((name, index) => ({
    _id: `tenant-${index + 1}`,
    name,
  }));
  const events: Row[] = [];
  const admin: Row = { _id: "admin-1", role: "platform_admin" };
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const rows = table === "tenants" ? tenants : events;
    const id = `${table === "tenants" ? "tenant" : "event"}-${rows.length + 1}`;
    rows.push({ _id: id, ...value });
    return id;
  });
  const ctx = {
    db: {
      get: async (id: string) => id === admin._id ? admin : null,
      query: (table: string) => {
        let rows = table === "tenants" ? [...tenants] : [];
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
          first: async () => rows[0] ?? null,
          unique: async () => {
            if (rows.length > 1) throw new Error("multiple matching tenants");
            return rows[0] ?? null;
          },
        };
        return cursor;
      },
      insert,
    },
  };
  return { ctx, tenants, events, insert };
}

async function invoke(ctx: unknown, name: string) {
  return (createForAdminInternal as unknown as Handler)._handler(ctx, { name, actorId: "admin-1" });
}

describe("tenant creation for admin onboarding", () => {
  it("rejects a duplicate normalized tenant name without reusing the existing tenant", async () => {
    const { ctx, tenants, insert } = fixture(["Existing Workspace"]);

    await expect(invoke(ctx, " Existing Workspace ")).rejects.toThrow(/already exists/);

    expect(insert).not.toHaveBeenCalled();
    expect(tenants).toHaveLength(1);
  });

  it("creates a new normalized tenant when the name is unused", async () => {
    const { ctx, tenants, events, insert } = fixture();

    await expect(invoke(ctx, "  New Workspace  ")).resolves.toBe("tenant-1");

    expect(insert).toHaveBeenNthCalledWith(1, "tenants", {
      name: "New Workspace",
      createdAt: expect.any(Number),
    });
    expect(insert).toHaveBeenNthCalledWith(2, "events", expect.objectContaining({
      tenantId: "tenant-1",
      type: "tenant.created",
      entity: "tenants",
      entityId: "tenant-1",
      actorId: "admin-1",
      summary: "Workspace created by platform administrator",
    }));
    expect(events).toHaveLength(1);
    expect(tenants).toHaveLength(1);
  });

  it("rejects non-platform actors before creating the tenant", async () => {
    const { ctx, tenants, insert } = fixture();
    const nonAdminContext = {
      db: {
        ...ctx.db,
        get: async () => ({ _id: "admin-1", role: "tenant_admin" }),
      },
    };

    await expect(invoke(nonAdminContext, "New Workspace")).rejects.toThrow(/platform admins/);
    expect(insert).not.toHaveBeenCalled();
    expect(tenants).toHaveLength(0);
  });
});
