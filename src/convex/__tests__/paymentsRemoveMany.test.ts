import { describe, expect, it } from "vitest";
import { removeMany } from "../payments";

type Row = Record<string, unknown> & { _id: string };

function fixture(role = "tenant_admin") {
  const rows: Record<string, Row[]> = {
    users: [{ _id: "admin-a", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [{ _id: "client-a", tenantId: "tenant-a", balanceDue: 700 }],
    bills: [
      { _id: "bill-a", tenantId: "tenant-a", clientId: "client-a", currency: "USD", total: 1_000, status: "partial" },
      { _id: "bill-b", tenantId: "tenant-b", clientId: "client-b", currency: "USD", total: 1_000, status: "open" },
    ],
    payments: [
      { _id: "pending-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a", status: "pending", amount: 100, currency: "USD", method: "cash", collectedBy: "collector-a" },
      { _id: "rejected-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a", status: "rejected", amount: 200, currency: "USD", method: "transfer", collectedBy: "collector-a" },
      { _id: "approved-a", tenantId: "tenant-a", clientId: "client-a", billId: "bill-a", status: "approved", amount: 300, currency: "USD", method: "cash", collectedBy: "collector-a" },
      { _id: "pending-b", tenantId: "tenant-b", clientId: "client-b", billId: "bill-b", status: "pending", amount: 100, currency: "USD", method: "cash", collectedBy: "collector-b" },
    ],
    events: [],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin-a" }) },
    runMutation: async () => undefined,
    db: {
      get: async (tableOrId: string, maybeId?: string) =>
        Object.values(rows).flat().find((row) => row._id === (maybeId ?? tableOrId)) ?? null,
      query: () => ({ collect: async () => [] }),
      normalizeId: (table: string, id: string) =>
        rows[table]?.some((row) => row._id === id) ? id : null,
      delete: async (tableOrId: string, maybeId?: string) => {
        const id = maybeId ?? tableOrId;
        const index = rows.payments.findIndex((row) => row._id === id);
        if (index >= 0) rows.payments.splice(index, 1);
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${rows[table].length}`;
        rows[table].push({ _id: id, ...value });
        return id;
      },
    },
  };
  return { ctx, rows };
}

async function invoke(ctx: unknown, ids: string[]) {
  const fn = removeMany as unknown as {
    _handler: (context: unknown, args: { ids: string[] }) => Promise<{ removed: number }>;
  };
  return fn._handler(ctx, { ids });
}

describe("bulk collection deletion", () => {
  it("allows a platform admin acting in the selected tenant", async () => {
    const { ctx, rows } = fixture("platform_admin");
    await expect(invoke(ctx, ["rejected-a"])).resolves.toEqual({ removed: 1 });
    expect(rows.payments.some((row) => row._id === "rejected-a")).toBe(false);
  });

  it("deletes selected pending and rejected rows once, audits each, and leaves balances unchanged", async () => {
    const { ctx, rows } = fixture();
    await expect(invoke(ctx, ["pending-a", "rejected-a", "pending-a"]))
      .resolves.toEqual({ removed: 2 });

    expect(rows.payments.map((row) => row._id)).toEqual(["approved-a", "pending-b"]);
    expect(rows.events.map((row) => row.type)).toEqual(["payment.deleted", "payment.deleted"]);
    expect(rows.events.every((row) => row.actorId === "admin-a" && row.tenantId === "tenant-a"))
      .toBe(true);
    expect(rows.events[0].summary).toContain("cash collection of 1 USD for bill bill-a (recorded by collector-a)");
    expect(rows.clients[0].balanceDue).toBe(700);
    expect(rows.bills[0].status).toBe("partial");
  });

  it.each(["collector", "office_operator", "customer"])(
    "denies %s before deleting anything",
    async (role) => {
      const { ctx, rows } = fixture(role);
      await expect(invoke(ctx, ["pending-a"])).rejects.toThrow(/Forbidden/);
      expect(rows.payments).toHaveLength(4);
      expect(rows.events).toHaveLength(0);
    },
  );

  it("denies an unauthenticated caller", async () => {
    const { ctx, rows } = fixture();
    const anonymous = { ...ctx, auth: { getUserIdentity: async () => null } };
    await expect(invoke(anonymous, ["pending-a"])).rejects.toThrow(/Not authenticated/);
    expect(rows.payments).toHaveLength(4);
  });

  it("rejects a mixed selection containing another tenant or an approved payment before writes", async () => {
    for (const id of ["pending-b", "approved-a"]) {
      const { ctx, rows } = fixture();
      await expect(invoke(ctx, ["pending-a", id])).rejects.toThrow();
      expect(rows.payments).toHaveLength(4);
      expect(rows.events).toHaveLength(0);
    }
  });

  it("refuses deletion when a pending record has inconsistent bill/client links or an invalid amount", async () => {
    const corruptions = [
      (rows: Record<string, Row[]>) => {
        rows.clients.push({ _id: "client-b", tenantId: "tenant-b" });
        Object.assign(rows.payments[0], { clientId: "client-b" });
      },
      (rows: Record<string, Row[]>) => {
        Object.assign(rows.payments[0], { billId: "bill-b" });
      },
      (rows: Record<string, Row[]>) => {
        Object.assign(rows.payments[0], { amount: Number.POSITIVE_INFINITY });
      },
    ];

    for (const corrupt of corruptions) {
      const { ctx, rows } = fixture();
      corrupt(rows);
      await expect(invoke(ctx, ["pending-a"])).rejects.toThrow(/inconsistent|invalid financial amount/);
      expect(rows.payments).toHaveLength(4);
      expect(rows.events).toHaveLength(0);
    }
  });

  it("blocks collection deletion for an archived client before writes", async () => {
    const { ctx, rows } = fixture();
    rows.clients[0].status = "archived";

    await expect(invoke(ctx, ["pending-a"])).rejects.toThrow(/archived clients/i);
    expect(rows.payments).toHaveLength(4);
    expect(rows.events).toHaveLength(0);
  });

  it("fails safely when a selected row has vanished or the batch exceeds the limit", async () => {
    const { ctx, rows } = fixture();
    await expect(invoke(ctx, ["pending-a", "missing"])).rejects.toThrow(/refresh and retry/);
    await expect(invoke(ctx, Array.from({ length: 101 }, (_, i) => `payment-${i}`)))
      .rejects.toThrow(/at most 100/);
    expect(rows.payments).toHaveLength(4);
    expect(rows.events).toHaveLength(0);
  });
});
