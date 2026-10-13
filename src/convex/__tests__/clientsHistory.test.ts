import { describe, expect, it } from "vitest";
import { clearHistory } from "../clients";
import { forEntity } from "../events";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(role = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role, tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    clients: [
      { _id: "client-a", tenantId: "tenant-a", code: "CL-001" },
      { _id: "client-b", tenantId: "tenant-b", code: "CL-002" },
    ],
    tvCables: [{ _id: "cable-a", clientId: "client-a", tenantId: "tenant-a" }],
    switches: [{ _id: "switch-a", clientId: "client-a", tenantId: "tenant-a" }],
    events: [
      { _id: "event-client", entity: "clients", entityId: "client-a", tenantId: "tenant-a" },
      { _id: "event-cable", entity: "tvCables", entityId: "cable-a", tenantId: "tenant-a", clientId: "client-a" },
      { _id: "event-switch", entity: "switches", entityId: "switch-a", tenantId: "tenant-a", clientId: "client-a" },
      { _id: "event-cable-old-owner", entity: "tvCables", entityId: "cable-a", tenantId: "tenant-a", clientId: "client-old" },
      { _id: "event-other", entity: "clients", entityId: "client-b", tenantId: "tenant-b" },
      { _id: "event-unrelated", entity: "bills", entityId: "bill-a", tenantId: "tenant-a" },
    ],
    readings: [{ _id: "reading-a", clientId: "client-a", tenantId: "tenant-a" }],
    bills: [{ _id: "bill-a", clientId: "client-a", tenantId: "tenant-a" }],
    payments: [{ _id: "payment-a", clientId: "client-a", tenantId: "tenant-a" }],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    db: {
      normalizeId: (table: string, id: string) => table === "clients" && id.startsWith("client-") ? id : null,
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      query: (table: string) => {
        let selected = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_name: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: (field: string, value: unknown) => {
                selected = selected.filter((row) => row[field] === value);
                return q;
              },
            };
            select(q);
            return cursor;
          },
          order: () => cursor,
          collect: async () => selected,
          take: async (limit: number) => selected.slice(0, limit),
        };
        return cursor;
      },
      delete: async (id: string) => {
        tables.events = tables.events.filter((event) => event._id !== id);
      },
      patch: async (id: string, value: Record<string, unknown>) => {
        const row = tables.events.find((event) => event._id === id);
        if (row) {
          for (const [key, fieldValue] of Object.entries(value)) {
            if (fieldValue === undefined) delete row[key];
            else row[key] = fieldValue;
          }
        }
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-audit`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
    },
  };
  return { ctx, tables };
}

async function invoke(ctx: unknown, id = "client-a") {
  return (clearHistory as unknown as Handler)._handler(ctx, { id });
}

async function clientHistory(ctx: unknown) {
  return (forEntity as unknown as Handler)._handler(ctx, {
    entity: "clients",
    entityId: "client-a",
  });
}

describe("client detail history clearing", () => {
  it("clears client timeline associations while retaining the underlying asset, financial, and reading history", async () => {
    const { ctx, tables } = fixture();
    const before = await clientHistory(ctx) as Row[];
    expect(before.map((event) => event._id).sort()).toEqual([
      "event-cable",
      "event-client",
      "event-switch",
    ]);
    await expect(invoke(ctx)).resolves.toEqual({ removed: 3 });
    expect(tables.events.map((event) => event._id)).toEqual([
      "event-cable",
      "event-switch",
      "event-cable-old-owner",
      "event-other",
      "event-unrelated",
      "events-audit",
    ]);
    expect(tables.events.find((event) => event._id === "event-cable")).not.toHaveProperty("clientId");
    expect(tables.events.find((event) => event._id === "event-switch")).not.toHaveProperty("clientId");
    expect(tables.events.find((event) => event._id === "event-cable-old-owner")?.clientId).toBe("client-old");
    expect(tables.events[tables.events.length - 1]).toMatchObject({ type: "client.history_cleared", clientId: "client-a", actorId: "admin" });
    expect(tables.readings).toHaveLength(1);
    expect(tables.bills).toHaveLength(1);
    expect(tables.payments).toHaveLength(1);
    const after = await clientHistory(ctx) as Row[];
    expect(after.map((event) => event._id)).toEqual(["events-audit"]);
  });

  it("denies operators and does not remove any history", async () => {
    const { ctx, tables } = fixture("office_operator");
    await expect(invoke(ctx)).rejects.toThrow(/Forbidden/);
    expect(tables.events).toHaveLength(6);
  });

  it("does not clear a client from another tenant", async () => {
    const { ctx, tables } = fixture();
    await expect(invoke(ctx, "client-b")).resolves.toEqual({ removed: 0 });
    expect(tables.events).toHaveLength(6);
  });
});
