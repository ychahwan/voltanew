import { describe, expect, it } from "vitest";
import { balance } from "../clients";

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: unknown, args: { clientId: string }) => Promise<unknown> };

function fixture(
  role: string,
  clientTenant = "tenant-a",
  historySize = 1,
  clientUserId = "user-a",
) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "user-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: clientTenant, userId: clientUserId, balanceDue: 99_999 }],
    bills: Array.from({ length: historySize }, (_, index) => ({
      _id: `bill-${index}`,
      tenantId: clientTenant,
      clientId: "client-a",
      status: "open",
      currency: "USD",
      total: index === 0 ? 1_000 : 1,
    })),
    payments: [{
      _id: "payment-a", tenantId: clientTenant, clientId: "client-a", billId: "bill-0",
      status: "approved", currency: "USD", amount: 250,
    }],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let filters: Array<[string, unknown]> = [];
        const cursor = {
          withIndex: (_name: string, build: (query: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
            filters = [];
            build({ eq: (field, value) => { filters.push([field, value]); return undefined; } });
            return cursor;
          },
          take: async (count: number) => (tables[table] ?? [])
            .filter((row) => filters.every(([field, value]) => row[field] === value))
            .slice(0, count),
        };
        return cursor;
      },
    },
  };
  return { ctx };
}

const invoke = (ctx: unknown, clientId: string) =>
  (balance as unknown as Handler)._handler(ctx, { clientId });

describe("client balance query authorization and integrity", () => {
  it("returns the canonical outstanding balance for the linked customer", async () => {
    const { ctx } = fixture("customer");
    await expect(invoke(ctx, "client-a")).resolves.toEqual({
      status: "available", amount: 750, byCurrency: [{ currency: "USD", amount: 750 }],
    });
  });

  it("does not expose another tenant's client balance", async () => {
    const { ctx } = fixture("tenant_admin", "tenant-b");
    await expect(invoke(ctx, "client-a")).resolves.toBeNull();
  });

  it("does not expose an unlinked customer's balance", async () => {
    const { ctx } = fixture("customer", "tenant-a", 1, "other-user");
    await expect(invoke(ctx, "client-a")).resolves.toBeNull();
  });

  it("allows authorized staff to read a client balance in their active tenant", async () => {
    const { ctx } = fixture("office_operator");
    await expect(invoke(ctx, "client-a")).resolves.toEqual({
      status: "available", amount: 750, byCurrency: [{ currency: "USD", amount: 750 }],
    });
  });

  it("fails closed when the client history exceeds the canonical read bound", async () => {
    const { ctx } = fixture("customer", "tenant-a", 8_001);
    await expect(invoke(ctx, "client-a")).resolves.toEqual({ status: "unavailable" });
  });
});
