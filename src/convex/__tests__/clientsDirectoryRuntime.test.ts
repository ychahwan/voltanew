// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { api } from "../_generated/api";
import { modules } from "../test.setup";

describe("client directory pagination runtime", () => {
  it("fails closed on legacy one-shot directory endpoints above their bounded compatibility limit", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Large directory",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 1_001; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Address",
          code: `CL-${index}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      return adminId;
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.clients.list, {})).rejects.toThrow(
      /1,000-row limit/,
    );
    await expect(asAdmin.query(api.clients.withMeta, {})).rejects.toThrow(
      /1,000-row limit/,
    );
  });

  it("bounds pages, follows tenant-index cursors, and joins only same-tenant network metadata", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Directory tenant",
        createdAt: 1,
      });
      const otherTenantId = await ctx.db.insert("tenants", {
        name: "Other tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientIds: Id<"clients">[] = [];
      for (let index = 0; index < 120; index += 1) {
        clientIds.push(
          await ctx.db.insert("clients", {
            tenantId,
            name: `Client ${index}`,
            address: "Address",
            code: `CL-${index}`,
            status: "active",
            balanceDue: 123,
            createdAt: index,
          }),
        );
      }
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Tenant cabinet",
        code: "CAB-1",
        location: "Site",
        zone: "North",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        cabinetId,
        clientId: clientIds[0],
        code: "CABLE-1",
        status: "active",
      });
      const foreignCabinet = await ctx.db.insert("cabinets", {
        tenantId: otherTenantId,
        kind: "tv",
        name: "Foreign cabinet",
        code: "CAB-X",
        location: "Other site",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId: otherTenantId,
        cabinetId: foreignCabinet,
        clientId: clientIds[1],
        code: "CABLE-X",
        status: "active",
      });
      return { tenantId, adminId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.clients.directoryPage, {
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(first.page).toHaveLength(100);
    expect(first.isDone).toBe(false);
    expect(first.page.some((client) => "balanceDue" in client)).toBe(false);
    const withAsset = first.page.find((client) => client.code === "CL-0");
    expect(withAsset?.cabinetCodes).toEqual(["CAB-1"]);
    expect(withAsset?.zone).toBe("North");
    const foreignAsset = first.page.find((client) => client.code === "CL-1");
    expect(foreignAsset?.cabinetCodes).toEqual([]);

    const rows = [...first.page];
    let cursor: string | null = first.continueCursor;
    let isDone = first.isDone;
    while (!isDone) {
      const next: typeof first = await asAdmin.query(
        api.clients.directoryPage,
        {
          paginationOpts: { numItems: 25, cursor },
        },
      );
      expect(next.page.length).toBeLessThanOrEqual(25);
      rows.push(...next.page);
      cursor = next.continueCursor;
      isDone = next.isDone;
    }
    expect(rows).toHaveLength(120);
    expect(new Set(rows.map((client) => client._id)).size).toBe(120);

    const customerId = await t.run((ctx) =>
      ctx.db.insert("users", {
        role: "customer",
        tenantId,
      }),
    );
    await expect(
      t.withIdentity({ subject: customerId }).query(api.clients.directoryPage, {
        paginationOpts: { numItems: 25, cursor: null },
      }),
    ).rejects.toThrow(/Forbidden/);
  });

  it("searches a client code across the tenant without walking earlier pages", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId, numericSuffixTargetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Code search",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Other code search",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 40; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Client ${index}`,
          address: "Address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      const targetId = await ctx.db.insert("clients", {
        tenantId,
        name: "Target client",
        address: "Address",
        code: "CL-000101",
        phone: "+96131234567",
        status: "active",
        balanceDue: 0,
        createdAt: 41,
      });
      const numericSuffixTargetId = await ctx.db.insert("clients", {
        // convex-test tokenizes on whitespace; hosted Convex also tokenizes
        // punctuation in the canonical CL-000102 code.
        tenantId,
        name: "Numeric suffix target",
        address: "Address",
        code: "CL 000102",
        status: "active",
        balanceDue: 0,
        createdAt: 43,
      });
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign target",
        address: "Address",
        code: "CL-000101",
        status: "active",
        balanceDue: 0,
        createdAt: 42,
      });
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign suffix target",
        address: "Address",
        code: "CL 000102",
        status: "active",
        balanceDue: 0,
        createdAt: 44,
      });
      return { adminId, targetId, numericSuffixTargetId };
    });

    const page = await t
      .withIdentity({ subject: adminId })
      .query(api.clients.directoryPage, {
        search: "CL-000101",
        paginationOpts: { numItems: 25, cursor: null },
      });
    expect(page.page.map((client) => client._id)).toEqual([targetId]);
    expect(page.isDone).toBe(true);

    const suffixPage = await t
      .withIdentity({ subject: adminId })
      .query(api.clients.directoryPage, {
        search: "000102",
        paginationOpts: { numItems: 25, cursor: null },
      });
    expect(suffixPage.page.map((client) => client._id)).toEqual([
      numericSuffixTargetId,
    ]);
    expect(suffixPage.isDone).toBe(true);
  });

  it("finds an exact code or phone when a cabinet or zone filter is active", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId, northCabinetId, southCabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Filtered exact client search",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 40; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Earlier client ${index}`,
          address: "Address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      const targetId = await ctx.db.insert("clients", {
        tenantId,
        name: "Target client",
        address: "Address",
        code: "CL-000101",
        phone: "+96131234567",
        status: "active",
        balanceDue: 0,
        createdAt: 41,
      });
      const northCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "North cabinet",
        code: "CAB-N",
        location: "North site",
        zone: "North",
        status: "operational",
      });
      const southCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "South cabinet",
        code: "CAB-S",
        location: "South site",
        zone: "South",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        cabinetId: northCabinetId,
        clientId: targetId,
        code: "TV-101",
        status: "active",
      });
      return { adminId, targetId, northCabinetId, southCabinetId };
    });
    const admin = t.withIdentity({ subject: adminId });

    const byCode = await admin.query(api.clients.findDirectoryMatch, {
      search: "CL-000101",
      status: "active",
      zone: "North",
      cabinetId: northCabinetId,
    });
    expect(byCode?._id).toBe(targetId);
    expect(byCode?.cabinetCodes).toEqual(["CAB-N"]);
    expect(byCode?.zone).toBe("North");

    const byPhone = await admin.query(api.clients.findDirectoryMatch, {
      search: "+961 31 234 567",
      cabinetId: northCabinetId,
    });
    expect(byPhone?._id).toBe(targetId);

    await expect(admin.query(api.clients.findDirectoryMatch, {
      search: "CL-000101",
      cabinetId: southCabinetId,
    })).resolves.toBeNull();
    await expect(admin.query(api.clients.findDirectoryMatch, {
      search: "CL-000101",
      status: "archived",
      zone: "North",
    })).resolves.toBeNull();
  });

  it("searches client family names through a tenant and status scoped directory page", async () => {
    const t = convexTest(schema, modules);
    const { adminId, activeId, archivedId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Family search",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Other family search",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const activeId = await ctx.db.insert("clients", {
        tenantId,
        name: "Dora",
        family: "Khoury",
        address: "Address",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const archivedId = await ctx.db.insert("clients", {
        tenantId,
        name: "Rami",
        family: "Khoury",
        address: "Address",
        code: "CL-000002",
        status: "archived",
        balanceDue: 0,
        createdAt: 2,
      });
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign",
        family: "Khoury",
        address: "Address",
        code: "CL-000003",
        status: "active",
        balanceDue: 0,
        createdAt: 3,
      });
      return { adminId, activeId, archivedId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const allFamilyMatches = await asAdmin.query(api.clients.directoryPage, {
      search: "Khoury",
      searchField: "family",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(allFamilyMatches.page.map((client) => client._id).sort()).toEqual(
      [activeId, archivedId].sort(),
    );

    const activeMatches = await asAdmin.query(api.clients.directoryPage, {
      search: "Khoury",
      searchField: "family",
      status: "active",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(activeMatches.page.map((client) => client._id)).toEqual([activeId]);
    expect(activeMatches.isDone).toBe(true);
  });

  it("applies the client status filter before pagination, including with identifier search", async () => {
    const t = convexTest(schema, modules);
    const { adminId, archivedId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Status filter",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 40; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Active ${index}`,
          address: "Address",
          code: `CL-${String(index + 1).padStart(6, "0")}`,
          status: "active",
          balanceDue: 0,
          createdAt: index,
        });
      }
      const archivedId = await ctx.db.insert("clients", {
        tenantId,
        name: "Archived target",
        address: "Address",
        code: "CL-000101",
        status: "archived",
        balanceDue: 0,
        createdAt: 41,
      });
      return { adminId, archivedId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const allArchived = await admin.query(api.clients.directoryPage, {
      status: "archived",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(allArchived.page.map((client) => client._id)).toEqual([archivedId]);
    expect(allArchived.isDone).toBe(true);

    const matchingArchived = await admin.query(api.clients.directoryPage, {
      search: "CL-000101",
      status: "archived",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(matchingArchived.page.map((client) => client._id)).toEqual([
      archivedId,
    ]);
    expect(matchingArchived.isDone).toBe(true);
  });

  it("uses bounded indexed quick-search sources and never returns another tenant's clients", async () => {
    const t = convexTest(schema, modules);
    const {
      adminId,
      collectorId,
      fieldId,
      tenantId,
      northCabinetId,
      localNameId,
      localCodeId,
      localPhoneId,
      foreignClientId,
      outOfZoneClientId,
    } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Quick search tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Other quick search tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const collectorId = await ctx.db.insert("users", {
        role: "collector",
        tenantId,
      });
      const fieldId = await ctx.db.insert("users", {
        role: "field_operator",
        tenantId,
      });
      const localNameId = await ctx.db.insert("clients", {
        tenantId,
        name: "Nadia NameMatch",
        family: "Engineer",
        address: "Address",
        code: "CL-900001",
        phone: "+96131234567",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const localCodeId = await ctx.db.insert("clients", {
        tenantId,
        name: "Other CodeMatch",
        address: "Address",
        code: "SPECIAL-0001",
        phone: "+96171234567",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const localPhoneId = await ctx.db.insert("clients", {
        tenantId,
        name: "Other PhoneMatch",
        address: "Address",
        code: "CL-900003",
        phone: "+96170123456",
        status: "active",
        balanceDue: 0,
        createdAt: 3,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Nadia Foreign",
        address: "Address",
        code: "SPECIAL-FOREIGN",
        phone: "+96131222222",
        status: "active",
        balanceDue: 0,
        createdAt: 4,
      });
      const outOfZoneClientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Nadia South",
        address: "Address",
        code: "CL-SOUTH-1",
        status: "active",
        balanceDue: 0,
        createdAt: 5,
      });
      const northCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "North",
        code: "CAB-NORTH",
        location: "North",
        zone: "North",
        status: "operational",
      });
      const southCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "South",
        code: "CAB-SOUTH",
        location: "South",
        zone: "South",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        cabinetId: northCabinetId,
        clientId: localNameId,
        code: "CABLE-NORTH",
        status: "active",
      });
      await ctx.db.insert("tvCables", {
        tenantId,
        cabinetId: southCabinetId,
        clientId: outOfZoneClientId,
        code: "CABLE-SOUTH",
        status: "active",
      });
      await ctx.db.insert("zoneStaffAssignments", {
        tenantId,
        userId: collectorId,
        zone: "North",
        kind: "collector",
        createdAt: 1,
      });
      for (let index = 0; index < 12; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Nadia ${index}`,
          family: "Bounded Result",
          address: "Address",
          code: `CL-BOUNDED-${index}`,
          status: "active",
          balanceDue: 0,
          createdAt: index + 5,
        });
      }
      return {
        adminId,
        collectorId,
        fieldId,
        tenantId,
        northCabinetId,
        localNameId,
        localCodeId,
        localPhoneId,
        foreignClientId,
        outOfZoneClientId,
      };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const asCollector = t.withIdentity({ subject: collectorId });
    const asField = t.withIdentity({ subject: fieldId });
    const nameResults = await asAdmin.query(api.clients.quickSearch, {
      q: "namematch",
    });
    expect(nameResults.results.map((row) => row._id)).toContain(localNameId);
    const foreignResults = await asAdmin.query(api.clients.quickSearch, {
      q: "foreign",
    });
    expect(foreignResults.results.map((row) => row._id)).not.toContain(foreignClientId);

    const familyResults = await asAdmin.query(api.clients.quickSearch, {
      q: "engineer",
    });
    expect(familyResults.results.map((row) => row._id)).toContain(localNameId);
    const cappedNameResults = await asAdmin.query(api.clients.quickSearch, {
      q: "nadia",
    });
    expect(cappedNameResults.results).toHaveLength(8);
    expect(cappedNameResults.results.map((row) => row._id)).not.toContain(
      foreignClientId,
    );

    const codeResults = await asAdmin.query(api.clients.quickSearch, {
      q: "special-",
    });
    expect(codeResults.results.map((row) => row._id)).toContain(localCodeId);
    expect(codeResults.results.map((row) => row._id)).not.toContain(foreignClientId);

    const phoneResults = await asAdmin.query(api.clients.quickSearch, {
      q: "070123",
    });
    expect(phoneResults.results.map((row) => row._id)).toContain(localPhoneId);
    expect(phoneResults.results.map((row) => row._id)).not.toContain(foreignClientId);

    const shortPhonePrefixResults = await asAdmin.query(
      api.clients.directoryPage,
      {
        paginationOpts: { numItems: 10, cursor: null },
        search: "70",
      },
    );
    expect(shortPhonePrefixResults.page.map((row) => row._id)).toContain(
      localPhoneId,
    );
    expect(shortPhonePrefixResults.page.map((row) => row._id)).not.toContain(
      foreignClientId,
    );

    const limitedResults = await asAdmin.query(api.clients.quickSearch, {
      q: "cl-900",
    });
    expect(limitedResults.results).toHaveLength(2);
    expect(limitedResults.results.every((row) => row.balanceByCurrency !== null)).toBe(
      true,
    );
    expect(
      limitedResults.results.every(
        (row) => !("address" in row) && !("balanceDue" in row),
      ),
    ).toBe(true);

    const collectorResults = await asCollector.query(api.clients.quickSearch, {
      q: "namematch",
    });
    expect(collectorResults.available).toBe(true);
    expect(collectorResults.results.map((row) => row._id)).toContain(localNameId);
    const collectorSouthResults = await asCollector.query(
      api.clients.quickSearch,
      { q: "nadia" },
    );
    expect(collectorSouthResults.results.map((row) => row._id)).not.toContain(
      outOfZoneClientId,
    );

    await t.run(async (ctx) => {
      for (let index = 0; index < 2_001; index += 1) {
        await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: `Unrelated ${index}`,
          code: `UNRELATED-${String(index).padStart(4, "0")}`,
          location: "Elsewhere",
          status: "operational",
        });
      }
    });
    const largeTenantCollectorResults = await asCollector.query(
      api.clients.quickSearch,
      { q: "namematch" },
    );
    expect(largeTenantCollectorResults.available).toBe(true);
    expect(largeTenantCollectorResults.results.map((row) => row._id)).toContain(
      localNameId,
    );
    await t.run(async (ctx) => {
      for (let index = 0; index < 100; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId,
          cabinetId: northCabinetId,
          clientId: localNameId,
          code: `CABLE-OVERLIMIT-${index}`,
          status: "active",
        });
      }
    });
    await expect(
      asCollector.query(api.clients.quickSearch, { q: "namematch" }),
    ).resolves.toMatchObject({ available: false, results: [] });
    await expect(
      asField.query(api.clients.quickSearch, { q: "namematch" }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asCollector.query(api.clients.directoryPage, {
        paginationOpts: { numItems: 25, cursor: null },
      }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asField.query(api.clients.directoryPage, {
        paginationOpts: { numItems: 25, cursor: null },
      }),
    ).rejects.toThrow(/Forbidden/);
  });
  it("applies family search, network filters, server sorting, and cursor pages", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientIds, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Filtered directory", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientIds: Id<"clients">[] = [];
      for (const [index, row] of [
        { name: "Maya", family: "Alpha", status: "active" as const, code: "CL-000003" },
        { name: "Alpha", family: "Brown", status: "active" as const, code: "CL-000001" },
        { name: "Maya", family: "Other", status: "suspended" as const, code: "CL-000002" },
      ].entries()) {
        clientIds.push(await ctx.db.insert("clients", {
          tenantId, ...row, address: "Address", balanceDue: 0, createdAt: index,
        }));
      }
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId, kind: "tv", name: "North cabinet", code: "CAB-01", location: "Site", zone: "North", status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId, cabinetId, clientId: clientIds[0], code: "TV-1", status: "active",
      });
      return { adminId, clientIds, cabinetId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.clients.directoryPage, {
      paginationOpts: { numItems: 1, cursor: null }, search: "Alpha", status: "active", sortBy: "code", sortDirection: "asc",
    });
    expect(first.page.map((client) => client._id)).toEqual([clientIds[1]]);
    const next = await asAdmin.query(api.clients.directoryPage, {
      paginationOpts: { numItems: 1, cursor: first.continueCursor }, search: "Alpha", status: "active", sortBy: "code", sortDirection: "asc",
    });
    expect(next.page.map((client) => client._id)).toEqual([clientIds[0]]);
    const north = await asAdmin.query(api.clients.directoryPage, {
      paginationOpts: { numItems: 25, cursor: null }, zone: "North", cabinetId,
    });
    expect(north.page.map((client) => client._id)).toEqual([clientIds[0]]);
  });

  it("sorts balances from bill history in the configured billing currency", async () => {
    const t = convexTest(schema, modules);
    const { adminId, clientIds } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Balance sort", createdAt: 1 });
      const adminId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientIds = await Promise.all([
        ctx.db.insert("clients", { tenantId, name: "A", address: "Address", code: "CL-A", status: "active", balanceDue: 9_999_999, createdAt: 1 }),
        ctx.db.insert("clients", { tenantId, name: "B", address: "Address", code: "CL-B", status: "active", balanceDue: 0, createdAt: 2 }),
      ]);
      await ctx.db.insert("settings", { tenantId, currency: "LBP", defaultCablePrice: 0, stationStatus: "operational", usdToLbpRate: 89_000 });
      await ctx.db.insert("bills", { tenantId, clientId: clientIds[0], year: 2026, month: 11, currency: "USD", lines: [], total: 100, status: "open", createdAt: 1, updatedAt: 1 });
      await ctx.db.insert("bills", { tenantId, clientId: clientIds[1], year: 2026, month: 11, currency: "LBP", lines: [], total: 10_000_000, status: "open", createdAt: 2, updatedAt: 2 });
      return { adminId, clientIds };
    });
    const page = await t.withIdentity({ subject: adminId }).query(api.clients.directoryPage, {
      paginationOpts: { numItems: 25, cursor: null }, sortBy: "balanceDue", sortDirection: "asc",
    });
    expect(page.page.map((client) => client._id)).toEqual(clientIds);
  });
});
