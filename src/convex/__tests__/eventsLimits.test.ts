import { describe, expect, it } from "vitest";
import { forEntity, recent, removeAll, removeMany, settingsChanges } from "../events";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(
  data: Record<string, Record<string, unknown>[]> = {},
  role = "tenant_admin",
) {
  const requestedLimits: number[] = [];
  const usedIndexes: string[] = [];
  const records = [
    { _id: "user-a", role, tenantId: "tenant-a" },
    { _id: "tenant-a", archived: false },
  ];
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) => records.find((record) => record._id === id)
        ?? Object.values(data).flat().find((record) => record._id === id)
        ?? null,
      normalizeId: (_table: string, id: string) => id,
      query: (table: string) => {
        let selected = [...(data[table] ?? [])];
        const cursor = {
          withIndex: (name: string, select: (q: unknown) => unknown) => {
            usedIndexes.push(`${table}.${name}`);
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
          take: async (limit: number) => {
            requestedLimits.push(limit);
            return selected.slice(0, limit);
          },
        };
        return cursor;
      },
    },
  };
  return { ctx, requestedLimits, usedIndexes };
}

const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as Handler)._handler(ctx, args);

describe("audit history query bounds", () => {
  it("caps arbitrary event feed limits to the server maximum", async () => {
    const { ctx, requestedLimits } = fixture();
    await invoke(recent, ctx, { limit: 1_000_000 });
    expect(requestedLimits).toEqual([500]);
  });

  it("caps arbitrary settings history limits to the server maximum", async () => {
    const { ctx, requestedLimits } = fixture();
    await invoke(settingsChanges, ctx, { limit: 1_000_000 });
    expect(requestedLimits).toEqual([500]);
  });

  it("caps arbitrary entity history limits to the server maximum", async () => {
    const { ctx, requestedLimits } = fixture();
    await invoke(forEntity, ctx, { entity: "bills", entityId: "bill-a", limit: 1_000_000 });
    expect(requestedLimits).toEqual([500]);
  });

  it("scopes direct entity history to the caller tenant in the index range", async () => {
    const foreignEvent = {
      _id: "event-foreign-switch",
      tenantId: "tenant-b",
      entity: "switches",
      entityId: "switch-a",
      type: "switch.updated",
      at: 10,
    };
    const { ctx, requestedLimits, usedIndexes } = fixture({
      switches: [{ _id: "switch-a", tenantId: "tenant-a" }],
      events: [foreignEvent],
    });
    await expect(invoke(forEntity, ctx, {
      entity: "switches",
      entityId: "switch-a",
    })).resolves.toEqual([]);
    // The mock applies all index equalities before returning rows; tenant-a is
    // part of the database range rather than a post-fetch-only check.
    expect(requestedLimits).toEqual([100]);
    expect(usedIndexes).toEqual(["events.by_tenant_entity_entityId"]);
  });

  it("rejects cabinet history expansion beyond the bounded asset page", async () => {
    const cables = Array.from({ length: 201 }, (_, index) => ({
      _id: `cable-${index}`,
      cabinetId: "cabinet-a",
    }));
    const { ctx, requestedLimits } = fixture({
      cabinets: [{ _id: "cabinet-a", tenantId: "tenant-a" }],
      tvCables: cables,
    });
    await expect(invoke(forEntity, ctx, {
      entity: "cabinets",
      entityId: "cabinet-a",
    })).rejects.toThrow(/too many assets/);
    expect(requestedLimits).toContain(201);
  });

  it("does not scan events for a foreign tenant's cabinet or client", async () => {
    const { ctx, requestedLimits } = fixture({
      cabinets: [{ _id: "cabinet-b", tenantId: "tenant-b" }],
      clients: [{ _id: "client-b", tenantId: "tenant-b" }],
    });
    await expect(invoke(forEntity, ctx, {
      entity: "cabinets",
      entityId: "cabinet-b",
    })).resolves.toEqual([]);
    await expect(invoke(forEntity, ctx, {
      entity: "clients",
      entityId: "client-b",
    })).resolves.toEqual([]);
    expect(requestedLimits).toEqual([]);
  });

  it("rejects oversized bulk history deletion before reading or deleting events", async () => {
    const events = Array.from({ length: 5_001 }, (_, index) => ({
      _id: `event-${index}`,
      tenantId: "tenant-a",
    }));
    const { ctx, requestedLimits } = fixture({ events });
    await expect(invoke(removeAll, ctx, {})).rejects.toThrow(/limited to 5000/);
    expect(requestedLimits).toEqual([5_001]);

    await expect(invoke(removeMany, ctx, {
      ids: Array.from({ length: 501 }, (_, index) => `event-${index}`),
    })).rejects.toThrow(/at most 500/);
  });

  it("denies history deletion to non-admin staff before querying event rows", async () => {
    const { ctx, requestedLimits } = fixture({}, "office_operator");
    await expect(invoke(removeAll, ctx, {})).rejects.toThrow(/Forbidden/);
    expect(requestedLimits).toEqual([]);
  });
});
