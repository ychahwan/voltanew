import { describe, expect, it, vi } from "vitest";
import { update } from "../settings";

type Row = Record<string, unknown> & { _id: string };

function fixture(withSettings = true) {
  const tables: Record<string, Row[]> = {
    users: [{ _id: "admin", role: "tenant_admin", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    settings: withSettings
      ? [{
          _id: "settings-a",
          tenantId: "tenant-a",
          currency: "USD",
          defaultCablePrice: 500,
          kwhRate: 10,
          switchFixedCost: 100,
          stationStatus: "operational",
          billDueDays: 20,
          switchTypes: [{ capacity: 10, kind: "mono", fixedCost: 100 }],
        }]
      : [],
    events: [],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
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
          collect: async () => rows,
        };
        return cursor;
      },
      insert: vi.fn(async (table: string, value: Record<string, unknown>) => {
        const row = { ...value, _id: `${table}-${tables[table].length}` };
        tables[table].push(row);
        return row._id;
      }),
      patch: vi.fn(async (id: string, patch: Record<string, unknown>) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((item) => item._id === id);
          if (index >= 0) {
            rows[index] = { ...rows[index], ...patch };
            return;
          }
        }
        throw new Error("not found");
      }),
    },
  };
  return { ctx, tables };
}

async function invoke(ctx: unknown, args: Record<string, unknown>) {
  return (update as unknown as {
    _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
  })._handler(ctx, args);
}

describe("settings mutation financial invariants", () => {
  it.each([false, true])(
    "rejects invalid prices before writing on create/update path: %s",
    async (withSettings) => {
      const { ctx } = fixture(withSettings);
      await expect(invoke(ctx, { defaultCablePrice: -1 })).rejects.toThrow(/Default cable price/);
      expect(ctx.db.patch).not.toHaveBeenCalled();
      expect(ctx.db.insert).not.toHaveBeenCalled();
    },
  );

  it("validates switch catalogs before creating the settings row", async () => {
    const { ctx } = fixture(false);
    await expect(
      invoke(ctx, {
        switchTypes: [
          { capacity: 10, kind: "mono" },
          { capacity: 10, kind: "mono" },
        ],
      }),
    ).rejects.toThrow(/Invalid switch type/);
    expect(ctx.db.insert).not.toHaveBeenCalled();
  });

  it("applies all supplied settings when initializing a missing settings row", async () => {
    const { ctx, tables } = fixture(false);
    await invoke(ctx, {
      currency: "LBP",
      defaultCablePrice: 725,
      aiProvider: "openai",
      aiModel: "gpt-test",
      aiPromptExtra: "Use short answers",
      theme: "ocean",
      zones: ["North", "North", "South"],
      switchTypes: [{ capacity: 20, kind: "triphase", fixedCost: 350 }],
    });

    expect(tables.settings).toHaveLength(1);
    expect(tables.settings[0]).toMatchObject({
      currency: "LBP",
      defaultCablePrice: 725,
      kwhRate: 10,
      switchFixedCost: 100,
      aiProvider: "openai",
      aiModel: "gpt-test",
      aiPromptExtra: "Use short answers",
      theme: "ocean",
      zones: ["North", "South"],
      switchTypes: [{ capacity: 20, kind: "triphase", fixedCost: 350 }],
    });
    expect(tables.events).toHaveLength(4);
    expect(tables.events.map((event) => event.summary)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Default cable price"),
        expect.stringContaining("Switch types and fixed prices"),
      ]),
    );
  });

  it("records a default cable price change in tenant history", async () => {
    const { ctx, tables } = fixture();
    await invoke(ctx, { defaultCablePrice: 725 });
    expect(tables.events).toHaveLength(1);
    expect(tables.events[0].summary).toContain("Default cable price: 5.00 → 7.25 USD");
  });

  it("audits switch fixed-cost edits even when the type labels stay the same", async () => {
    const { ctx, tables } = fixture();
    await invoke(ctx, {
      switchTypes: [{ capacity: 10, kind: "mono", fixedCost: 250 }],
    });
    expect(tables.events).toHaveLength(1);
    expect(tables.events[0].summary).toMatch(/10A 1\.00.*10A 2\.50/);
  });

  it("audits integration changes without persisting secrets or private prompts in history", async () => {
    const { ctx, tables } = fixture();
    const secret = "EAA123456789secrettoken";
    const prompt = "Never disclose the internal outage escalation policy";
    const endpoint = "https://api.openai.com/v1";
    await invoke(ctx, {
      aiProvider: "openai",
      aiPromptExtra: prompt,
      openaiBaseUrl: endpoint,
      openaiApiKey: "sk-proj-this-is-a-private-api-key-123456",
      whatsappAccessToken: secret,
      whatsappPhoneNumberId: "123456789012345",
      whatsappFromNumber: "+14155550123",
    });

    const integrationEvents = tables.events.filter((event) => event.type === "settings.integration_changed");
    expect(integrationEvents.map((event) => event.summary)).toEqual([
      "AI provider configuration updated",
      "WhatsApp integration credentials updated",
    ]);
    const serializedEvents = JSON.stringify(integrationEvents);
    expect(serializedEvents).not.toContain(secret);
    expect(serializedEvents).not.toContain(prompt);
    expect(serializedEvents).not.toContain(endpoint);
    expect(serializedEvents).not.toContain("sk-proj-");
  });
});
