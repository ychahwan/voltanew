// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("restricts Internet assignments to one tenant and keeps retired plans on existing cables", async () => {
  const t = convexTest(schema, modules);
  const fixture = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Internet test",
      createdAt: 1,
    });
    const other = await ctx.db.insert("tenants", {
      name: "Other",
      createdAt: 1,
    });
    const admin = await ctx.db.insert("users", {
      tenantId,
      role: "tenant_admin",
    });
    const foreignAdmin = await ctx.db.insert("users", {
      tenantId: other,
      role: "tenant_admin",
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Client",
      code: "CL1",
      address: "Test",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      name: "Internet",
      code: "NET",
      kind: "internet",
      location: "Test",
      status: "operational",
    });
    return { admin, foreignAdmin, clientId, cabinetId };
  });
  const admin = t.withIdentity({ subject: fixture.admin });
  const foreign = t.withIdentity({ subject: fixture.foreignAdmin });
  const planId = await admin.mutation(api.internet.createPlan, {
    name: "100 GB",
    allowanceGb: 100,
    monthlyPrice: 3000,
    currency: "USD",
  });
  expect((await admin.query(api.internet.plans, {})).find((plan) => plan._id === planId)?.currency).toBe("USD");
  const args = {
    clientId: fixture.clientId,
    cabinetId: fixture.cabinetId,
    planId,
    code: "NET1",
    activationDate: "2026-04-14",
  };
  await expect(
    foreign.mutation(api.internet.createCable, args),
  ).rejects.toThrow();
  await expect(
    admin.mutation(api.internet.createCable, {
      ...args,
      activationDate: "2026-02-30",
    }),
  ).rejects.toThrow();
  const cableId = await admin.mutation(api.internet.createCable, args);
  const nextPlan = await admin.mutation(api.internet.createPlan, {
    name: "200 GB",
    allowanceGb: 200,
    monthlyPrice: 5000,
    currency: "LBP",
  });
  await expect(
    foreign.mutation(api.internet.reassignPlan, {
      id: cableId,
      planId: nextPlan,
      effectiveMonth: "2027-02",
    }),
  ).rejects.toThrow();
  await expect(
    admin.mutation(api.internet.reassignPlan, {
      id: cableId,
      planId: nextPlan,
      effectiveMonth: "2026-03",
    }),
  ).rejects.toThrow();
  await admin.mutation(api.internet.reassignPlan, {
    id: cableId,
    planId: nextPlan,
    effectiveMonth: "2027-02",
  });
  await expect(
    admin.mutation(api.internet.reassignPlan, {
      id: cableId,
      planId: nextPlan,
      effectiveMonth: "2027-02",
    }),
  ).rejects.toThrow();
  expect((await admin.query(api.internet.counts, {})).total).toBe(1);
  const largePage = await admin.query(api.internet.cables, {
    paginationOpts: { numItems: 100, cursor: null },
  });
  expect(largePage.page).toHaveLength(1);
  const scoped = await admin.query(api.internet.cables, {
    clientId: fixture.clientId,
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(scoped.page).toHaveLength(1);
  const cabinetPage = await admin.query(api.internet.cables, {
    cabinetId: fixture.cabinetId,
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(cabinetPage.page).toHaveLength(1);
  await expect(
    foreign.query(api.internet.cables, {
      clientId: fixture.clientId,
      paginationOpts: { numItems: 25, cursor: null },
    }),
  ).rejects.toThrow();
  const topology = await admin.query(api.cabinets.topologyStatsPage, {
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(
    topology.page.find((row) => row.cabinetId === fixture.cabinetId)
      ?.internetCount,
  ).toBe(1);
  await expect(
    admin.mutation(api.internet.createCable, args),
  ).rejects.toThrow();
  await admin.mutation(api.internet.retirePlan, { id: planId });
  await expect(
    admin.mutation(api.internet.createCable, { ...args, code: "NET2" }),
  ).rejects.toThrow();
  const page = await admin.query(api.internet.cables, {
    paginationOpts: { numItems: 25, cursor: null, id: 9 },
  });
  expect(page.page).toHaveLength(1);
  expect(page.page[0].monthlyPrice).toBe(3000);
  expect(page.page[0].priceCurrency).toBe("USD");
  const foreignPage = await foreign.query(api.internet.cables, {
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(foreignPage.page).toHaveLength(0);
});

it("supports search, status filtering, detail lookup, edit, remap, history, and delete with tenant isolation", async () => {
  const t = convexTest(schema, modules);
  const fixture = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "Internet parity",
      createdAt: 1,
    });
    const other = await ctx.db.insert("tenants", {
      name: "Foreign",
      createdAt: 1,
    });
    const admin = await ctx.db.insert("users", {
      tenantId,
      role: "tenant_admin",
    });
    const foreignAdmin = await ctx.db.insert("users", {
      tenantId: other,
      role: "tenant_admin",
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId,
      name: "Alice",
      code: "CLA",
      address: "Main",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId,
      name: "Bob",
      code: "CLB",
      address: "Side",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    const foreignClient = await ctx.db.insert("clients", {
      tenantId: other,
      name: "Eve",
      code: "CLE",
      address: "Other",
      status: "active",
      balanceDue: 0,
      createdAt: 3,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      name: "Net Cab",
      code: "NC-1",
      kind: "internet",
      location: "North",
      zone: "Zone A",
      status: "operational",
    });
    return { admin, foreignAdmin, clientA, clientB, foreignClient, cabinetId };
  });

  const admin = t.withIdentity({ subject: fixture.admin });
  const foreign = t.withIdentity({ subject: fixture.foreignAdmin });
  const plan1 = await admin.mutation(api.internet.createPlan, {
    name: "Base 50 GB",
    allowanceGb: 50,
    monthlyPrice: 2000,
    currency: "USD",
  });
  const plan2 = await admin.mutation(api.internet.createPlan, {
    name: "Pro 150 GB",
    allowanceGb: 150,
    monthlyPrice: 4500,
    currency: "LBP",
  });

  const cable1 = await admin.mutation(api.internet.createCable, {
    clientId: fixture.clientA,
    cabinetId: fixture.cabinetId,
    planId: plan1,
    code: "NET-100",
    activationDate: "2026-01-10",
  });
  const cable2 = await admin.mutation(api.internet.createCable, {
    clientId: fixture.clientA,
    cabinetId: fixture.cabinetId,
    planId: plan1,
    code: "FIB-200",
    activationDate: "2026-01-15",
  });

  // Search and status filters
  await admin.mutation(api.internet.updateCable, {
    id: cable2,
    status: "suspended",
  });
  const activeOnly = await admin.query(api.internet.cables, {
    status: "active",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(activeOnly.page.map((row) => row.code)).toEqual(["NET-100"]);
  const suspendedOnly = await admin.query(api.internet.cables, {
    status: "suspended",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(suspendedOnly.page.map((row) => row.code)).toEqual(["FIB-200"]);
  const prefixMatch = await admin.query(api.internet.cables, {
    search: "NET-",
    paginationOpts: { numItems: 25, cursor: null },
  });
  expect(prefixMatch.page.map((row) => row.code)).toEqual(["NET-100"]);

  // Schedule plan change, then verify activationDate cannot move past it
  await admin.mutation(api.internet.reassignPlan, {
    id: cable1,
    planId: plan2,
    effectiveMonth: "2026-06",
  });
  await expect(
    admin.mutation(api.internet.updateCable, {
      id: cable1,
      activationDate: "2026-07-01",
    }),
  ).rejects.toThrow();

  // Edit activationDate, toggle waive, remap client (foreign rejected)
  await admin.mutation(api.internet.updateCable, {
    id: cable1,
    activationDate: "2026-02-01",
    waived: true,
  });
  await expect(
    admin.mutation(api.internet.updateCable, {
      id: cable1,
      clientId: fixture.foreignClient,
    }),
  ).rejects.toThrow();
  await admin.mutation(api.internet.updateCable, {
    id: cable1,
    clientId: fixture.clientB,
  });

  // Detail lookup and audit history respect tenant boundaries
  const detail = await admin.query(api.internet.getCable, { id: cable1 });
  expect(detail?.clientName).toBe("Bob");
  expect(detail?.waived).toBe(true);
  expect(detail?.activationDate).toBe("2026-02-01");
  expect(detail?.planHistory[0]?.planName).toBe("Pro 150 GB");
  expect(await foreign.query(api.internet.getCable, { id: cable1 })).toBeNull();
  expect(await admin.query(api.internet.getCable, { id: "not-an-id" })).toBeNull();

  const events = await admin.query(api.events.forEntity, {
    entity: "internetCables",
    entityId: cable1,
  });
  expect(events.length).toBeGreaterThanOrEqual(4);
  expect(
    await foreign.query(api.events.forEntity, {
      entity: "internetCables",
      entityId: cable1,
    }),
  ).toEqual([]);

  // clientMappingCandidates supports kind: "internet" and respects tenant scope
  const mappingCandidates = await admin.query(
    api.network.clientMappingCandidates,
    {
      kind: "internet",
      clientId: fixture.clientA,
      search: "NET",
    },
  );
  expect(mappingCandidates.map((row) => row.code)).toEqual(["NET-100"]);
  expect(mappingCandidates[0]?.meta).toBe("Pro 150 GB");
  expect(
    (
      await admin.query(api.network.clientMappingCandidates, {
        kind: "internet",
        clientId: fixture.clientB,
      })
    ).map((row) => row.code),
  ).toEqual(["FIB-200"]);
  expect(
    await foreign.query(api.network.clientMappingCandidates, {
      kind: "internet",
      clientId: fixture.clientA,
    }),
  ).toEqual([]);

  // Delete enforces tenant ownership
  await expect(
    foreign.mutation(api.internet.removeCable, { id: cable2 }),
  ).rejects.toThrow();
  await admin.mutation(api.internet.removeCable, { id: cable2 });
  expect(await admin.query(api.internet.getCable, { id: cable2 })).toBeNull();
  expect((await admin.query(api.internet.counts, {})).total).toBe(1);
});
