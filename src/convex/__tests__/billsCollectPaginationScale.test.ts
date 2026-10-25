// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("pages a collection period with more bills than the former 1,000-row ceiling", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Large collection tenant",
      createdAt: 1,
    });
    const adminId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Collection client",
      address: "Test site",
      code: "CL-COLLECT-PAGE",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    for (let index = 0; index < 1_005; index += 1) {
      await ctx.db.insert("bills", {
        tenantId,
        clientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 100,
        number: index + 1,
        status: "open",
        createdAt: index + 1,
        updatedAt: index + 1,
      });
    }
    for (let index = 0; index < 2; index += 1) {
      await ctx.db.insert("bills", {
        tenantId,
        clientId,
        year: 2026,
        month: 10,
        currency: "USD",
        lines: [],
        total: 100,
        number: 1_006 + index,
        status: "partial",
        createdAt: 1_006 + index,
        updatedAt: 1_006 + index,
      });
    }
    return { tenantId, adminId };
  });

  const admin = t.withIdentity({ subject: ids.adminId });
  const seen: string[] = [];
  type CollectPage = {
    page: Array<{ _id: string }>;
    continueCursor: string;
    isDone: boolean;
  };
  let cursor: string | null = null;
  let isDone = false;
  let requests = 0;
  while (!isDone) {
    const result: CollectPage = await admin.query(api.bills.listCollect, {
      year: 2026,
      month: 10,
      paginationOpts: { numItems: 25, cursor },
    });
    seen.push(...result.page.map((bill) => bill._id));
    cursor = result.continueCursor;
    isDone = result.isDone;
    requests += 1;
    expect(requests).toBeLessThanOrEqual(50);
  }

  expect(seen).toHaveLength(1_007);
  expect(new Set(seen).size).toBe(1_007);
  expect(requests).toBe(41);
});

it("paginates an assigned collector without scanning the full tenant network", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Large collector network",
      createdAt: 1,
    });
    const collectorId = await ctx.db.insert("users", {
      role: "collector",
      tenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Scoped client",
      address: "Test site",
      code: "CL-ZONE-PAGE",
      phone: "+9613123456",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const targetCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "tv",
      name: "North cabinet",
      code: "CAB-NORTH",
      location: "North",
      zone: "North",
      status: "operational",
    });
    const southClientId = await ctx.db.insert("clients", {
      tenantId,
      name: "South client",
      address: "Test site",
      code: "CL-SOUTH-PAGE",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    const southCabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "tv",
      name: "South cabinet",
      code: "CAB-SOUTH",
      location: "South",
      zone: "South",
      status: "operational",
    });
    await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: targetCabinetId,
      clientId,
      code: "TVC-ZONE-PAGE",
      status: "active",
    });
    await ctx.db.insert("tvCables", {
      tenantId,
      cabinetId: southCabinetId,
      clientId: southClientId,
      code: "TVC-SOUTH-PAGE",
      status: "active",
    });
    await ctx.db.insert("zoneStaffAssignments", {
      tenantId,
      zone: "North",
      userId: collectorId,
      kind: "collector",
      createdAt: 1,
    });
    await ctx.db.insert("bills", {
      tenantId,
      clientId,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      number: 1,
      status: "open",
      createdAt: 1,
      updatedAt: 1,
    });
    await ctx.db.insert("bills", {
      tenantId,
      clientId: southClientId,
      year: 2026,
      month: 10,
      currency: "USD",
      lines: [],
      total: 100,
      number: 2,
      status: "open",
      createdAt: 2,
      updatedAt: 2,
    });
    for (let index = 0; index < 2_001; index += 1) {
      await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: `Unassigned cabinet ${index}`,
        code: `CAB-UNASSIGNED-${index}`,
        location: "Other",
        status: "operational",
      });
    }
    return { tenantId, collectorId };
  });

  const collector = t.withIdentity({ subject: ids.collectorId });
  const scope = await collector.query(api.bills.collectScope, {
    year: 2026,
    month: 10,
  });
  expect(scope).toEqual({ available: true, zones: ["North"], total: null });

  const result = await collector.query(api.bills.listCollect, {
    year: 2026,
    month: 10,
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(result.page.map((bill) => bill.client?.code)).toEqual(["CL-ZONE-PAGE"]);
  expect(result.page[0]?.zone).toBe("North");
  expect(result.isDone).toBe(true);

  const searchScope = await collector.query(api.bills.collectScope, {
    year: 2026,
    month: 10,
    q: "CL-ZONE-PAGE",
  });
  expect(searchScope).toEqual({ available: true, zones: ["North"], total: 1 });
  const searchedBills = await collector.query(api.bills.listCollect, {
    year: 2026,
    month: 10,
    q: "CL-ZONE-PAGE",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(searchedBills.page.map((bill) => bill.client?.code)).toEqual(["CL-ZONE-PAGE"]);
  const phoneSearch = await collector.query(api.bills.listCollect, {
    year: 2026,
    month: 10,
    q: "03123456",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(phoneSearch.page.map((bill) => bill.client?.code)).toEqual(["CL-ZONE-PAGE"]);
  const outOfZoneSearch = await collector.query(api.bills.listCollect, {
    year: 2026,
    month: 10,
    q: "CL-SOUTH-PAGE",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(outOfZoneSearch.page).toEqual([]);

  // Ambiguous/partial search used to build a tenant-wide topology map and
  // fail because of the 2,001 unrelated cabinets above. Candidate-scoped
  // zone resolution still returns only the North client's bill.
  const partialSearchScope = await collector.query(api.bills.collectScope, {
    year: 2026,
    month: 10,
    q: "client",
  });
  expect(partialSearchScope).toEqual({
    available: true,
    zones: ["North"],
    total: 1,
  });
  const partialSearch = await collector.query(api.bills.listCollect, {
    year: 2026,
    month: 10,
    q: "client",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(partialSearch.page.map((bill) => bill.client?.code)).toEqual([
    "CL-ZONE-PAGE",
  ]);

  const webBills = await collector.query(api.bills.list, {
    year: 2026,
    month: 10,
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(webBills.page.map((bill) => bill.clientInfo?.code)).toEqual(["CL-ZONE-PAGE"]);
});
