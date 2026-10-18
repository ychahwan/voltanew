import { describe, expect, it } from "vitest";
import { summary } from "../overview";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(
  role: string,
  clients?: Record<string, unknown>[],
  cabinets?: Record<string, unknown>[],
) {
  const users = [{ _id: "user-a", role, tenantId: "tenant-a" }];
  const tables: Record<string, Record<string, unknown>[]> = {
    clients: clients ?? [
      { _id: "client-a", tenantId: "tenant-a", status: "active", name: "Private Name", phone: "+96100000000" },
      { _id: "client-b", tenantId: "tenant-a", status: "suspended", name: "Other Name" },
    ],
    cabinets: cabinets ?? [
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
          take: async (count: number) => rows.slice(0, count),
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
    expect(result).toEqual({ available: true, activeClients: 1, cabinetCount: 2, attentionCabinets: 1 });
    expect(JSON.stringify(result)).not.toContain("Private Name");
    expect(JSON.stringify(result)).not.toContain("CAB-PRIVATE");
  });

  it("returns zeroed internal counts to a customer", async () => {
    await expect(invoke(fixture("customer"))).resolves.toEqual({
      available: true,
      activeClients: 0,
      cabinetCount: 0,
      attentionCabinets: 0,
    });
  });

  it("returns an explicit unavailable state when tenant client history exceeds the bound", async () => {
    const clients = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `client-${index}`, tenantId: "tenant-a", status: "active",
    }));
    await expect(invoke(fixture("collector", clients))).resolves.toEqual({ available: false });
  });

  it("returns an explicit unavailable state when tenant cabinet history exceeds the bound", async () => {
    const cabinets = Array.from({ length: 1_001 }, (_, index) => ({
      _id: `cabinet-${index}`, tenantId: "tenant-a", status: "operational",
    }));
    await expect(invoke(fixture("collector", undefined, cabinets))).resolves.toEqual({ available: false });
  });
});
