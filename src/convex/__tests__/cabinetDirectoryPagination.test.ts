// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("cabinet directory scale bounds", () => {
  it("finds picker cabinets by a name or a code fragment without a prefix", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Picker search",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        // convex-test splits full-text search terms on spaces, while the hosted
        // search index additionally tokenizes punctuation in cabinet codes.
        tenantId,
        kind: "electricity",
        name: "Cedar Street Station",
        code: "EL POWER 77",
        location: "Cedar Street",
        status: "operational",
      });
      return { adminId, cabinetId };
    });
    const admin = t.withIdentity({ subject: adminId });
    const byName = await admin.query(api.cabinets.searchOptions, {
      q: "cedar",
      kind: "electricity",
    });
    const byCodeFragment = await admin.query(api.cabinets.searchOptions, {
      q: "77",
      kind: "electricity",
    });
    expect(byName.map((cabinet) => cabinet._id)).toContain(cabinetId);
    expect(byCodeFragment.map((cabinet) => cabinet._id)).toContain(cabinetId);
  });

  it("applies cabinet kind and status before cursor pagination and code search", async () => {
    const t = convexTest(schema, modules);
    const { adminId, targetId, suffixSearchTargetId } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Cabinet filter",
          createdAt: 1,
        });
        const adminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId,
        });
        for (let index = 0; index < 40; index += 1) {
          await ctx.db.insert("cabinets", {
            tenantId,
            kind: "tv",
            name: `TV ${index}`,
            code: `TV-${String(index).padStart(3, "0")}`,
            location: "Site",
            status: "operational",
          });
        }
        const targetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "Offline target",
          code: "EL-000101",
          location: "Site",
          status: "offline",
        });
        const suffixSearchTargetId = await ctx.db.insert("cabinets", {
          // convex-test splits search text on spaces (the hosted Convex index
          // additionally splits punctuation such as the hyphen in EL-002).
          tenantId,
          kind: "electricity",
          name: "Suffix search target",
          code: "EL 002",
          location: "Site",
          status: "operational",
        });
        return { adminId, targetId, suffixSearchTargetId };
      },
    );
    const admin = t.withIdentity({ subject: adminId });
    const filtered = await admin.query(api.cabinets.directoryPage, {
      kind: "electricity",
      status: "offline",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(filtered.page.map((cabinet) => cabinet._id)).toEqual([targetId]);
    expect(filtered.isDone).toBe(true);

    const searched = await admin.query(api.cabinets.directoryPage, {
      search: "EL-000101",
      kind: "electricity",
      status: "offline",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(searched.page.map((cabinet) => cabinet._id)).toEqual([targetId]);
    expect(searched.isDone).toBe(true);

    const suffixSearch = await admin.query(api.cabinets.directoryPage, {
      search: "002",
      kind: "electricity",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(suffixSearch.page.map((cabinet) => cabinet._id)).toEqual([
      suffixSearchTargetId,
    ]);
    expect(suffixSearch.isDone).toBe(true);
  });

  it("pages cabinets and reports exact, overflow, and corrupt-tenant device counts", async () => {
    const t = convexTest(schema, modules);
    const {
      tenantId,
      adminId,
      tvCabinetId,
      electricCabinetId,
      corruptCabinetId,
    } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Cabinet directory tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign cabinet tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Cabinet client",
        address: "Site",
        code: "CL-CAB",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign client",
        address: "Other",
        code: "CL-FOREIGN",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const tvCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Dense TV",
        code: "CAB-000-TV",
        location: "Site",
        status: "operational",
      });
      const electricCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Electric",
        code: "CAB-001-EL",
        location: "Site",
        status: "operational",
      });
      const corruptCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Corrupt TV",
        code: "CAB-002-TV",
        location: "Site",
        status: "operational",
      });
      for (let index = 0; index < 60; index += 1) {
        await ctx.db.insert("cabinets", {
          tenantId,
          kind: index % 2 === 0 ? "tv" : "electricity",
          name: `Cabinet ${index}`,
          code: `CAB-${String(index + 10).padStart(3, "0")}`,
          location: "Site",
          status: "operational",
        });
      }
      for (let index = 0; index < 202; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId,
          cabinetId: tvCabinetId,
          clientId,
          code: `TV-${String(index).padStart(3, "0")}`,
          status: "active",
        });
      }
      await ctx.db.insert("switches", {
        tenantId,
        cabinetId: electricCabinetId,
        clientId,
        code: "SW-1",
        cableCode: "CB-1",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("tvCables", {
        tenantId: foreignTenantId,
        cabinetId: corruptCabinetId,
        clientId: foreignClientId,
        code: "TV-FOREIGN-LINK",
        status: "active",
      });
      return {
        tenantId,
        adminId,
        tvCabinetId,
        electricCabinetId,
        corruptCabinetId,
      };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.cabinets.directoryPage, {
      paginationOpts: { numItems: 5_000, cursor: null },
    });
    expect(first.page).toHaveLength(25);
    expect(first.isDone).toBe(false);
    const dense = first.page.find((cabinet) => cabinet._id === tvCabinetId);
    expect(dense).toMatchObject({
      deviceCount: 200,
      deviceCountExact: false,
      deviceCountAvailable: true,
    });
    const electric = first.page.find(
      (cabinet) => cabinet._id === electricCabinetId,
    );
    expect(electric).toMatchObject({
      deviceCount: 1,
      deviceCountExact: true,
      deviceCountAvailable: true,
    });
    const corrupt = first.page.find(
      (cabinet) => cabinet._id === corruptCabinetId,
    );
    expect(corrupt).toMatchObject({
      deviceCount: null,
      deviceCountExact: false,
      deviceCountAvailable: false,
    });

    const rows = [...first.page];
    let cursor: string | null = first.continueCursor;
    let done = first.isDone;
    while (!done) {
      const next: typeof first = await asAdmin.query(
        api.cabinets.directoryPage,
        {
          paginationOpts: { numItems: 25, cursor },
        },
      );
      expect(next.page.length).toBeLessThanOrEqual(25);
      rows.push(...next.page);
      cursor = next.continueCursor;
      done = next.isDone;
    }
    expect(rows).toHaveLength(63);
    expect(new Set(rows.map((cabinet) => cabinet._id)).size).toBe(63);
    expect(rows.every((cabinet) => cabinet.tenantId === tenantId)).toBe(true);

    const codeSearch = await asAdmin.query(api.cabinets.directoryPage, {
      search: "CAB-002-TV",
      paginationOpts: { numItems: 25, cursor: null },
    });
    const nameSearch = await asAdmin.query(api.cabinets.directoryPage, {
      search: "Dense TV",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(codeSearch.page.map((cabinet) => cabinet._id)).toContain(
      corruptCabinetId,
    );
    expect(nameSearch.page.map((cabinet) => cabinet._id)).toContain(
      tvCabinetId,
    );
    expect(codeSearch.isDone).toBe(true);
    expect(nameSearch.isDone).toBe(true);

    const customerId = await t.run((ctx) =>
      ctx.db.insert("users", { role: "customer", tenantId }),
    );
    await expect(
      t
        .withIdentity({ subject: customerId })
        .query(api.cabinets.directoryPage, {
          paginationOpts: { numItems: 25, cursor: null },
        }),
    ).resolves.toMatchObject({ page: [], isDone: true });
  });

  it("bounds legacy cabinet list/tree and tenant-wide device count endpoints", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Legacy cabinet limit",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Client",
        address: "Site",
        code: "CL-1",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const denseCabinet = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Dense",
        code: "CAB-0000",
        location: "Site",
        status: "operational",
      });
      for (let index = 0; index < 2_001; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId,
          cabinetId: denseCabinet,
          clientId,
          code: `TV-${String(index).padStart(4, "0")}`,
          status: "active",
        });
      }
      for (let index = 0; index < 1_000; index += 1) {
        await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: `Cabinet ${index}`,
          code: `EL-${String(index).padStart(4, "0")}`,
          location: "Site",
          status: "operational",
        });
      }
      return adminId;
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.cabinets.list, {})).rejects.toThrow(
      /1,000-row limit/,
    );
    await expect(asAdmin.query(api.cabinets.connections, {})).rejects.toThrow(
      /1,000-row limit/,
    );
    await expect(asAdmin.query(api.cabinets.deviceCounts, {})).rejects.toThrow(
      /2,000-row safety limit/,
    );
  });

  it("searches a bounded tenant-scoped cabinet picker and preserves an authorized selection", async () => {
    const t = convexTest(schema, modules);
    const { adminId, customerId, tenantCabinet, foreignCabinet } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Picker tenant",
          createdAt: 1,
        });
        const otherTenantId = await ctx.db.insert("tenants", {
          name: "Other picker tenant",
          createdAt: 2,
        });
        const adminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId,
        });
        const customerId = await ctx.db.insert("users", {
          role: "customer",
          tenantId,
        });
        const tenantCabinet = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "North Station",
          code: "EL-NORTH-001",
          location: "North",
          status: "operational",
        });
        const foreignCabinet = await ctx.db.insert("cabinets", {
          tenantId: otherTenantId,
          kind: "electricity",
          name: "Foreign Station",
          code: "EL-NORTH-002",
          location: "Elsewhere",
          status: "operational",
        });
        for (let index = 0; index < 25; index += 1) {
          await ctx.db.insert("cabinets", {
            tenantId,
            kind: "electricity",
            name: `North Station ${index}`,
            code: `EL-NORTH-${String(index + 10).padStart(3, "0")}`,
            location: "North",
            status: "operational",
          });
        }
        return { adminId, customerId, tenantCabinet, foreignCabinet };
      },
    );

    const asAdmin = t.withIdentity({ subject: adminId });
    const matches = await asAdmin.query(api.cabinets.searchOptions, {
      q: "EL-NORTH-",
      kind: "electricity",
      selectedId: foreignCabinet,
    });
    expect(matches).toHaveLength(20);
    expect(matches.every((cabinet) => cabinet._id !== foreignCabinet)).toBe(
      true,
    );
    await expect(
      asAdmin.query(api.cabinets.searchOptions, {
        q: "",
        kind: "electricity",
        selectedId: tenantCabinet,
      }),
    ).resolves.toEqual([expect.objectContaining({ _id: tenantCabinet })]);
    await expect(
      asAdmin.query(api.cabinets.searchOptions, {
        q: "EL-NORTH-",
        kind: "tv",
      }),
    ).resolves.toEqual([]);
    await expect(
      t
        .withIdentity({ subject: customerId })
        .query(api.cabinets.searchOptions, {
          q: "EL-NORTH-",
          kind: "electricity",
        }),
    ).resolves.toEqual([]);
  });
});
