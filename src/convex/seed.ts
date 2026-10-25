import { mutation } from "./overviewAggregates";
import { requireTenantAdmin } from "./roles";
import { seedSwitchTypeCatalog } from "../lib/switch-types";
import { reserveClientCodes } from "./clients";
import type { Id } from "./_generated/dataModel";

export const demoData = mutation({
  args: {},
  handler: async (ctx) => {
    const { tenantId } = await requireTenantAdmin(ctx);

    // Guard: only seed once
    const existing = await ctx.db
      .query("cabinets")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .first();
    if (existing) return { seeded: false };

    const now = Date.now();
    const year = new Date().getFullYear();
    const month = new Date().getMonth() + 1;

    // Cabinets
    const tvCab = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "tv",
      name: "TV Cabinet A",
      code: "TV-A",
      location: "Main street, bldg 12",
      gpsLat: 33.8938,
      gpsLng: 35.5018,
      status: "operational",
    });
    const elecCab = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "Electricity Cabinet 1",
      code: "EL-1",
      location: "Generator room, zone 3",
      gpsLat: 33.895,
      gpsLng: 35.503,
      status: "operational",
    });

    // Settings already created at tenant bootstrap. Reuse them, ensuring the
    // dynamic switch-type catalog exists (tenants created before the feature
    // may lack it — purging legacy prices means switches need catalog types).
    let settings = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .unique();
    if (!settings) {
      const settingsId = await ctx.db.insert("settings", {
        tenantId,
        currency: "USD" as const,
        defaultCablePrice: 500,
        kwhRate: 10,
        switchFixedCost: 100,
        usdToLbpRate: 89000,
        stationStatus: "operational" as const,
        billDueDays: 20,
        switchTypes: seedSwitchTypeCatalog(),
      });
      settings = await ctx.db.get(settingsId);
    } else if (!(settings.switchTypes as unknown[] | undefined)?.length) {
      // Older row without a catalog: seed one so the switches below pass
      // catalog validation.
      await ctx.db.patch(settings._id, { switchTypes: seedSwitchTypeCatalog() });
      settings = await ctx.db.get(settings._id);
    }

    // Clients
    const clients = [
      { name: "Ali Hassan", family: "Hassan", address: "Bldg 12, 3rd floor", building: "12", street: "Main St" },
      { name: "Maria Karam", family: "Karam", address: "Bldg 5, ground floor", building: "5", street: "Cedar Ave" },
      { name: "John Adams", family: "Adams", address: "Bldg 8, 2nd floor", building: "8", street: "Main St" },
    ];
    const clientIds: Id<"clients">[] = [];
    const clientCodes = await reserveClientCodes(ctx, tenantId, clients.length);
    for (const [index, c] of clients.entries()) {
      const id = await ctx.db.insert("clients", {
        tenantId,
        name: c.name,
        family: c.family,
        address: c.address,
        building: c.building,
        street: c.street,
        code: clientCodes[index]!,
        status: "active",
        balanceDue: 0,
        createdAt: now,
      });
      clientIds.push(id);
    }

    // TV cables
    await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: tvCab,
      clientId: clientIds[0],
      code: "TVC-001",
      price: settings?.defaultCablePrice,
      status: "active",
    });
    await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: tvCab,
      clientId: clientIds[1],
      code: "TVC-002",
      price: 700, // per-cable override
      status: "active",
    });
    await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: tvCab,
      clientId: clientIds[2],
      code: "TVC-003",
      status: "active",
    });

    // Switches: fixed + consumption
    const sw0 = await ctx.db.insert("switches", {
      tenantId,
      cabinetId: elecCab,
      clientId: clientIds[0],
      code: "SW-001",
      cableCode: "ELC-A1",
      type: "10A",
      billingMode: "fixed",
      status: "active",
    });
    const sw1 = await ctx.db.insert("switches", {
      tenantId,
      cabinetId: elecCab,
      clientId: clientIds[1],
      code: "SW-002",
      cableCode: "ELC-A2",
      type: "15A",
      billingMode: "consumption",
      status: "active",
    });
    await ctx.db.insert("switches", {
      tenantId,
      cabinetId: elecCab,
      clientId: clientIds[2],
      code: "SW-003",
      cableCode: "ELC-A3",
      type: "30A-3Φ",
      billingMode: "fixed",
      price: 2000,
      status: "active",
    });

    // Reading for SW-002 this month: 120 kWh
    await ctx.db.insert("readings", {
      tenantId,
      switchId: sw1,
      clientId: clientIds[1],
      year,
      month,
      prevValue: 10250,
      currValue: 10370,
      kwh: 120,
      recordedBy: (await requireTenantAdmin(ctx)).user._id,
      createdAt: now,
    });

    // Generate bills for this month via the same core path used by the app
    const { generateBillsForPeriodCore } = await import("./bills");
    // Seed only the sample accounts created above. Never sweep existing tenant
    // clients when the tenant happens to have no cabinets yet.
    await generateBillsForPeriodCore(ctx, tenantId, year, month, clientIds);

    // Seed the expense template + sample expenses
    const { seedExpensesCore } = await import("./expenses");
    await seedExpensesCore(ctx, tenantId);

    // Seed a few sample tasks
    const { seedTasksCore } = await import("./tasks");
    await seedTasksCore(ctx, tenantId);

    return { seeded: true, clientIds, sw0, sw1 };
  },
});
