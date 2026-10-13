import { describe, expect, it } from "vitest";
import { assignZoneStaff, get as getSettings, zoneStaff } from "../settings";

type Row = Record<string, unknown> & { _id: string };

function fixture(targetRole?: string, callerRole = "tenant_admin") {
  const tables: Record<string, Row[]> = {
    users: [
      { _id: "admin", role: callerRole, tenantId: "tenant-a" },
      { _id: "target", role: targetRole, tenantId: "tenant-a", name: "Target" },
    ],
    tenants: [{ _id: "tenant-a", archived: false }],
    settings: [{
      _id: "settings-a",
      tenantId: "tenant-a",
      currency: "USD",
      defaultCablePrice: 500,
      stationStatus: "operational",
      zones: ["Zone A"],
      switchTypes: [{ capacity: 10, kind: "mono" }],
      aiProvider: "openai",
      aiModel: "private-model-name",
      aiPromptExtra: "private tenant instructions",
      openaiBaseUrl: "https://api.openai.com/v1",
      openaiApiKey: "private-key",
      geminiApiKey: "private-key",
      whatsappPhoneNumberId: "12345678",
      whatsappAccessToken: "EAAsecretvalue",
      whatsappFromNumber: "+14155550123",
    }],
    zoneStaffAssignments: [],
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
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
      patch: async () => undefined,
      delete: async () => undefined,
    },
  };
  return { ctx, tables };
}

describe("settings and zone staffing authorization", () => {
  it("redacts tenant AI instructions and operating catalogs from customer settings", async () => {
    const { ctx } = fixture(undefined, "customer");
    const handler = getSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };

    const result = await handler._handler(ctx, {});

    expect(result.currency).toBe("USD");
    expect(result.stationStatus).toBe("operational");
    expect(result.aiModel).toBeUndefined();
    expect(result.aiPromptExtra).toBeUndefined();
    expect(result.switchTypes).toEqual([]);
    expect(result.zones).toEqual([]);
    expect(result.openaiBaseUrl).toBeUndefined();
    expect(result.hasOpenaiKey).toBe(false);
    expect(result.hasGeminiKey).toBe(false);
    expect(result.hasWhatsappCredentials).toBe(false);
  });

  it("rejects assignment of accounts without a recognized staff role", async () => {
    const { ctx, tables } = fixture(undefined);
    const handler = assignZoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await expect(
      handler._handler(ctx, {
        zone: "Zone A",
        userId: "target",
        kind: "collector",
      }),
    ).rejects.toThrow(/recognized staff accounts/);
    expect(tables.zoneStaffAssignments).toHaveLength(0);
  });

  it("does not include role-less accounts in the zone staffing directory", async () => {
    const { ctx } = fixture(undefined);
    const handler = zoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<{
        staff: Array<{ _id: string }>;
      }>;
    };

    const result = await handler._handler(ctx, {});
    expect(result.staff.map((row) => row._id)).toEqual(["admin"]);
  });

  it.each(["office_operator", "field_operator", "collector", "customer"])(
    "does not expose zone staffing to %s",
    async (role) => {
      const { ctx } = fixture(undefined, role);
      const handler = zoneStaff as unknown as {
        _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
      };
      await expect(handler._handler(ctx, {})).rejects.toThrow(/Forbidden/);
    },
  );
});
