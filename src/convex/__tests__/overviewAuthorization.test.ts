import { describe, expect, it } from "vitest";
import { summary } from "../overview";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role: string) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tables: Record<string, Record<string, unknown>[]> = {
    clients: [
      { _id: "client-a", tenantId: "tenant-a", status: "active", name: "Private Name", phone: "+96100000000" },
      { _id: "client-b", tenantId: "tenant-a", status: "suspended", name: "Other Name" },
    ],
    cabinets: [
      { _id: "cabinet-a", tenantId: "tenant-a", status: "offline", code: "CAB-PRIVATE" },
      { _id: "cabinet-b", tenantId: "tenant-a", status: "operational", code: "CAB-2" },
    ],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) =>
        [...users, { _id: "tenant-a", archived: false }].find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let rows = tables[table] ?? [];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = { eq: (field: string, value: unknown) => {
              rows = rows.filter((row) => row[field] === value);
              return q;
            } };
            select(q);
            return cursor;
          },
          collect: async () => rows,
        };
        return cursor;
      },
    },
  };
  return ctx;
}

async function invoke(ctx: unknown) {
  return (summary as unknown as Handler)._handler(ctx, {});
}

describe("overview summary privacy", () => {
  it("returns only aggregate counts to an authorized collector", async () => {
    const result = await invoke(fixture("collector"));
    expect(result).toEqual({ activeClients: 1, cabinetCount: 2, attentionCabinets: 1 });
    expect(JSON.stringify(result)).not.toContain("Private Name");
    expect(JSON.stringify(result)).not.toContain("CAB-PRIVATE");
  });

  it("returns zeroed internal counts to a customer", async () => {
    await expect(invoke(fixture("customer"))).resolves.toEqual({
      activeClients: 0,
      cabinetCount: 0,
      attentionCabinets: 0,
    });
  });
});
