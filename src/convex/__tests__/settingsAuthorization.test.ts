import { describe, expect, it, vi } from "vitest";
import {
  assignZoneStaff,
  get as getSettings,
  unassignZoneStaff,
  update as updateSettings,
  zoneStaff,
} from "../settings";
import { settingsChanges } from "../events";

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
          take: async (count: number) => rows.slice(0, count),
          order: () => cursor,
        };
        return cursor;
      },
      insert: async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-${tables[table].length}`;
        tables[table].push({ ...value, _id: id });
        return id;
      },
      patch: async (id: string, patch: Record<string, unknown>) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows[index] = { ...rows[index], ...patch };
        }
      },
      delete: async (id: string) => {
        for (const rows of Object.values(tables)) {
          const index = rows.findIndex((row) => row._id === id);
          if (index >= 0) rows.splice(index, 1);
        }
      },
    },
  };
  return { ctx, tables };
}

describe("settings and zone staffing authorization", () => {
  it("ignores a foreign tenant override for tenant administrators", async () => {
    const { ctx, tables } = fixture(undefined, "tenant_admin");
    tables.tenants.push({ _id: "tenant-b", archived: false });
    tables.settings.push({
      _id: "settings-b",
      tenantId: "tenant-b",
      currency: "LBP",
      aiModel: "foreign-private-model",
    });
    const handler = getSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };

    const result = await handler._handler(ctx, { tenantId: "tenant-b" });

    expect(result._id).toBe("settings-a");
    expect(result.currency).toBe("USD");
    expect(result.aiModel).toBe("private-model-name");
  });

  it("allows only platform admins to choose a settings tenant", async () => {
    const { ctx, tables } = fixture(undefined, "platform_admin");
    tables.tenants.push({ _id: "tenant-b", archived: false });
    tables.settings.push({
      _id: "settings-b",
      tenantId: "tenant-b",
      currency: "LBP",
      aiModel: "tenant-b-model",
    });
    const handler = getSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };

    const result = await handler._handler(ctx, { tenantId: "tenant-b" });

    expect(result._id).toBe("settings-b");
    expect(result.currency).toBe("LBP");
  });

  it("normalizes legacy settings rows without an AI provider to the existing default", async () => {
    const { ctx, tables } = fixture(undefined, "tenant_admin");
    delete tables.settings[0]!.aiProvider;
    const handler = getSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };

    const result = await handler._handler(ctx, {});

    expect(result._id).toBe("settings-a");
    expect(result.aiProvider).toBe("gemini");
  });

  it("saves validated tenant paper dimensions and rejects portrait sizes before writing", async () => {
    const { ctx, tables } = fixture();
    const handler = updateSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await handler._handler(ctx, { receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });
    expect(tables.settings[0]).toMatchObject({ receiptPaperWidthMm: 250, receiptPaperHeightMm: 100 });

    const before = { ...tables.settings[0] };
    await expect(handler._handler(ctx, { receiptPaperWidthMm: 120, receiptPaperHeightMm: 130 })).rejects.toThrow(/greater than its height/);
    expect(tables.settings[0]).toEqual(before);
  });

  it("saves up to five validated business phone numbers per tenant", async () => {
    const { ctx, tables } = fixture();
    const handler = updateSettings as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await handler._handler(ctx, { businessPhoneNumbers: [" +961 1 234 567 ", "+961 3 456 789"] });
    expect(tables.settings[0]).toMatchObject({ businessPhoneNumbers: ["+961 1 234 567", "+961 3 456 789"] });

    const before = { ...tables.settings[0] };
    await expect(handler._handler(ctx, { businessPhoneNumbers: ["+961 1 234 567", "123456", "", "123456", "123456", "123456", "123456"] })).rejects.toThrow(/up to five valid/);
    expect(tables.settings[0]).toEqual(before);
  });

  it.each(["office_operator", "field_operator", "collector", "customer"])(
    "denies %s from changing settings before any write",
    async (role) => {
      const { ctx } = fixture(undefined, role);
      const handler = updateSettings as unknown as {
        _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
      };
      const patch = vi.fn();
      const insert = vi.fn();
      const deniedContext = {
        ...ctx,
        db: { ...ctx.db, patch, insert },
      };

      await expect(handler._handler(deniedContext, {
        tenantId: "tenant-a",
        whatsappAccessToken: "EAA123456789secrettoken",
      })).rejects.toThrow(/Forbidden/);
      expect(patch).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
    },
  );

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

  it.each(["office_operator", "field_operator", "collector", "tenant_admin", "platform_admin"])(
    "never returns integration secrets to %s settings readers",
    async (role) => {
      const { ctx } = fixture(undefined, role);
      const handler = getSettings as unknown as {
        _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
      };

      const result = await handler._handler(ctx, {});
      const serialized = JSON.stringify(result);
      for (const secret of ["private-key", "EAAsecretvalue", "+14155550123"]) {
        expect(serialized).not.toContain(secret);
      }
      for (const field of [
        "openaiApiKey",
        "geminiApiKey",
        "whatsappPhoneNumberId",
        "whatsappAccessToken",
        "whatsappFromNumber",
      ]) {
        expect(result).not.toHaveProperty(field);
      }
    },
  );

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

  it("stores the configured zone label when assignment input differs by case", async () => {
    const { ctx, tables } = fixture("collector");
    const handler = assignZoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await handler._handler(ctx, {
      zone: " zone a ",
      userId: "target",
      kind: "collector",
    });

    expect(tables.zoneStaffAssignments).toEqual([
      expect.objectContaining({
        tenantId: "tenant-a",
        zone: "Zone A",
        userId: "target",
        kind: "collector",
      }),
    ]);
  });

  it("normalizes a legacy assignment instead of creating a case-variant duplicate", async () => {
    const { ctx, tables } = fixture("collector");
    tables.zoneStaffAssignments.push({
      _id: "legacy-assignment",
      tenantId: "tenant-a",
      zone: "zone a",
      userId: "target",
      kind: "field",
    });
    const handler = assignZoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await handler._handler(ctx, {
      zone: "ZONE A",
      userId: "target",
      kind: "collector",
    });

    expect(tables.zoneStaffAssignments).toEqual([
      expect.objectContaining({
        _id: "legacy-assignment",
        zone: "Zone A",
        kind: "collector",
      }),
    ]);
  });

  it("removes an assignment using a case-insensitive configured zone label", async () => {
    const { ctx, tables } = fixture("collector");
    tables.zoneStaffAssignments.push({
      _id: "assignment-a",
      tenantId: "tenant-a",
      zone: "Zone A",
      userId: "target",
      kind: "collector",
    });
    const handler = unassignZoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await handler._handler(ctx, {
      zone: "zone a",
      userId: "target",
    });

    expect(tables.zoneStaffAssignments).toHaveLength(0);
  });

  it("fails closed on duplicate legacy zone assignment rows", async () => {
    const { ctx, tables } = fixture("field_operator");
    tables.zoneStaffAssignments.push(
      { _id: "assignment-a", tenantId: "tenant-a", zone: "Zone A", userId: "target", kind: "field" },
      { _id: "assignment-b", tenantId: "tenant-a", zone: "Zone A", userId: "target", kind: "collector" },
    );
    const handler = assignZoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<void>;
    };

    await expect(handler._handler(ctx, {
      zone: "Zone A",
      userId: "target",
      kind: "field",
    })).rejects.toThrow(/Duplicate zone assignments/);
    expect(tables.zoneStaffAssignments).toHaveLength(2);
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

  it("fails closed when a legacy zone assignment points to another tenant's user", async () => {
    const { ctx, tables } = fixture(undefined);
    tables.users.push({
      _id: "foreign-staff",
      role: "field_operator",
      tenantId: "tenant-b",
      name: "Foreign private name",
      phone: "+19990000000",
    });
    tables.zoneStaffAssignments.push({
      _id: "foreign-assignment",
      tenantId: "tenant-a",
      zone: "Zone A",
      userId: "foreign-staff",
      kind: "field",
    });
    const handler = zoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
    };

    await expect(handler._handler(ctx, {})).rejects.toThrow(/invalid staff reference/);
  });

  it("does not expose a foreign actor identity through tenant settings history", async () => {
    const { ctx, tables } = fixture(undefined);
    tables.tenants.push({ _id: "tenant-b", archived: false });
    tables.users.push({
      _id: "foreign-actor",
      role: "tenant_admin",
      tenantId: "tenant-b",
      name: "Foreign private name",
      phone: "+19990000000",
    });
    tables.events.push({
      _id: "event-a",
      tenantId: "tenant-a",
      type: "settings.price_changed",
      actorId: "foreign-actor",
      at: 1,
      summary: "Rate changed",
    });
    const handler = settingsChanges as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<Array<{ actorName: string | null }>>;
    };

    const result = await handler._handler(ctx, {});

    expect(result).toEqual([
      expect.objectContaining({ actorName: null, summary: "Rate changed" }),
    ]);
  });

  it("does not scan the customer directory to build the zone staff picker", async () => {
    const { ctx, tables } = fixture(undefined);
    for (let index = 0; index < 1_200; index += 1) {
      tables.users.push({ _id: `customer-${index}`, role: "customer", tenantId: "tenant-a" });
    }
    const handler = zoneStaff as unknown as {
      _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<{ staff: Array<{ _id: string }> }>;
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
