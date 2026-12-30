// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("network pagination and client option search", () => {
  it("filters cable and switch directories before cursor paging without crossing tenants", async () => {
    const t = convexTest(schema, modules);
    const { adminId, matchingSwitchIds, foreignSwitchId } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Filtered network tenant",
          createdAt: 1,
        });
        const foreignTenantId = await ctx.db.insert("tenants", {
          name: "Foreign filtered network tenant",
          createdAt: 2,
        });
        const adminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId,
        });
        const clientId = await ctx.db.insert("clients", {
          tenantId,
          name: "Filtered client",
          address: "Test",
          code: "CL-FILTERED",
          status: "active",
          balanceDue: 0,
          createdAt: 1,
        });
        const cabinetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "Filtered cabinet",
          code: "EL-FILTERED",
          location: "Test",
          status: "operational",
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
        const foreignCabinetId = await ctx.db.insert("cabinets", {
          tenantId: foreignTenantId,
          kind: "electricity",
          name: "Foreign cabinet",
          code: "EL-FOREIGN",
          location: "Other",
          status: "operational",
        });
        for (let index = 0; index < 53; index += 1) {
          await ctx.db.insert("switches", {
            tenantId,
            clientId,
            cabinetId,
            code: `SW-MATCH-${String(index).padStart(3, "0")}`,
            cableCode: `EL-${index}`,
            type: "Custom 10A",
            billingMode: "consumption",
            status: "active",
          });
        }
        for (let index = 0; index < 60; index += 1) {
          await ctx.db.insert("switches", {
            tenantId,
            clientId,
            cabinetId,
            code: `SW-OTHER-${String(index).padStart(3, "0")}`,
            cableCode: `OT-${index}`,
            type: "Legacy 5A",
            billingMode: "fixed",
            status: "active",
          });
        }
        for (let index = 0; index < 7; index += 1) {
          await ctx.db.insert("tvCables", {
            tenantId,
            clientId,
            cabinetId,
            code: `TV-SUSP-${index}`,
            status: "suspended",
          });
        }
        await ctx.db.insert("tvCables", {
          tenantId: foreignTenantId,
          clientId: foreignClientId,
          cabinetId: foreignCabinetId,
          code: "TV-SUSP-FOREIGN",
          status: "suspended",
        });
        const foreignSwitchId = await ctx.db.insert("switches", {
          tenantId: foreignTenantId,
          clientId: foreignClientId,
          cabinetId: foreignCabinetId,
          code: "SW-MATCH-FOREIGN",
          cableCode: "EL-FOREIGN",
          type: "Custom 10A",
          billingMode: "consumption",
          status: "active",
        });
        const matchingSwitchIds = await ctx.db
          .query("switches")
          .withIndex("by_tenant_type_code", (q) =>
            q.eq("tenantId", tenantId).eq("type", "Custom 10A"),
          )
          .take(60);
        return {
          adminId,
          matchingSwitchIds: matchingSwitchIds.map(({ _id }) => _id),
          foreignSwitchId,
        };
      },
    );
    const admin = t.withIdentity({ subject: adminId });
    const cablePage = await admin.query(api.network.tvCablePage, {
      status: "suspended",
      search: "TV-SUSP",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(cablePage.page).toHaveLength(7);
    expect(cablePage.page.every((row) => row.status === "suspended")).toBe(
      true,
    );
    expect(cablePage.isDone).toBe(true);

    const firstSwitchPage = await admin.query(api.network.switchPage, {
      type: "Custom 10A",
      billingMode: "consumption",
      status: "active",
      search: "SW-MATCH",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(firstSwitchPage.page).toHaveLength(50);
    expect(
      firstSwitchPage.page.every(
        (row) =>
          row.type === "Custom 10A" &&
          row.billingMode === "consumption" &&
          row.status === "active",
      ),
    ).toBe(true);
    expect(
      firstSwitchPage.page.some((row) => row._id === foreignSwitchId),
    ).toBe(false);
    const secondSwitchPage = await admin.query(api.network.switchPage, {
      type: "Custom 10A",
      billingMode: "consumption",
      status: "active",
      search: "SW-MATCH",
      paginationOpts: { numItems: 50, cursor: firstSwitchPage.continueCursor },
    });
    expect(secondSwitchPage.page).toHaveLength(3);
    expect(secondSwitchPage.isDone).toBe(true);
    expect(
      new Set(
        [...firstSwitchPage.page, ...secondSwitchPage.page].map(
          (row) => row._id,
        ),
      ).size,
    ).toBe(53);
    expect(
      new Set(
        [...firstSwitchPage.page, ...secondSwitchPage.page].map(
          (row) => row._id,
        ),
      ),
    ).toEqual(new Set(matchingSwitchIds));
  });

  it("bounds asset pages, labels rows from the same tenant, and advances cursors", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Network tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Other tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Local Network Client",
        address: "Test",
        code: "CL-000001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Local cabinet",
        code: "TV-1",
        location: "Test",
        zone: "North",
        status: "operational",
      });
      for (let index = 0; index < 65; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId,
          clientId,
          cabinetId,
          code: `TV-${String(index).padStart(3, "0")}`,
          status: "active",
        });
        await ctx.db.insert("switches", {
          tenantId,
          clientId,
          cabinetId,
          code: `SW-${String(index).padStart(3, "0")}`,
          cableCode: `EL-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Local Network Client Foreign",
        address: "Elsewhere",
        code: "CL-OTHER",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "tv",
        name: "Foreign cabinet",
        code: "TV-X",
        location: "Other",
        status: "operational",
      });
      await ctx.db.insert("tvCables", {
        tenantId: foreignTenantId,
        clientId: foreignClientId,
        cabinetId: foreignCabinetId,
        code: "TV-FOREIGN",
        status: "active",
      });
      await ctx.db.insert("switches", {
        tenantId: foreignTenantId,
        clientId: foreignClientId,
        cabinetId: foreignCabinetId,
        code: "SW-FOREIGN",
        cableCode: "EL-X",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      return { adminId };
    });

    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(
      asAdmin.query(api.network.directoryCounts, {}),
    ).resolves.toEqual({
      tvCables: 65,
      switches: 65,
    });
    const cablePage = await asAdmin.query(api.network.tvCablePage, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    const switchPage = await asAdmin.query(api.network.switchPage, {
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(cablePage.page).toHaveLength(50);
    expect(switchPage.page).toHaveLength(50);
    expect(
      cablePage.page.every(
        (row) =>
          row.clientName === "Local Network Client" &&
          row.cabinetCode === "TV-1",
      ),
    ).toBe(true);
    expect(
      switchPage.page.every(
        (row) =>
          row.clientName === "Local Network Client" &&
          row.cabinetZone === "North",
      ),
    ).toBe(true);
    expect(cablePage.page.some((row) => row.code === "TV-FOREIGN")).toBe(false);
    expect(switchPage.page.some((row) => row.code === "SW-FOREIGN")).toBe(
      false,
    );

    const largeCablePage = await asAdmin.query(api.network.tvCablePage, {
      paginationOpts: { numItems: 100, cursor: null },
    });
    const largeSwitchPage = await asAdmin.query(api.network.switchPage, {
      paginationOpts: { numItems: 100, cursor: null },
    });
    expect(largeCablePage.page).toHaveLength(65);
    expect(largeSwitchPage.page).toHaveLength(65);
    expect(largeCablePage.isDone).toBe(true);
    expect(largeSwitchPage.isDone).toBe(true);

    const nextCablePage = await asAdmin.query(api.network.tvCablePage, {
      paginationOpts: { numItems: 50, cursor: cablePage.continueCursor },
    });
    const nextSwitchPage = await asAdmin.query(api.network.switchPage, {
      paginationOpts: { numItems: 50, cursor: switchPage.continueCursor },
    });
    expect(nextCablePage.page).toHaveLength(15);
    expect(nextSwitchPage.page).toHaveLength(15);
    const searchedCable = await asAdmin.query(api.network.tvCablePage, {
      search: "TV-060",
      paginationOpts: { numItems: 50, cursor: null },
    });
    const searchedSwitch = await asAdmin.query(api.network.switchPage, {
      search: "SW-060",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(searchedCable.page.map((row) => row.code)).toEqual(["TV-060"]);
    expect(searchedSwitch.page.map((row) => row.code)).toEqual(["SW-060"]);
    expect(searchedCable.isDone).toBe(true);
    expect(searchedSwitch.isDone).toBe(true);
    const invalidCableSearch = await asAdmin.query(api.network.tvCablePage, {
      search: "TV code with spaces",
      paginationOpts: { numItems: 50, cursor: null },
    });
    const invalidSwitchSearch = await asAdmin.query(api.network.switchPage, {
      search: "switch code with spaces",
      paginationOpts: { numItems: 50, cursor: null },
    });
    expect(invalidCableSearch).toMatchObject({ page: [], isDone: true });
    expect(invalidSwitchSearch).toMatchObject({ page: [], isDone: true });
    expect(
      new Set([...cablePage.page, ...nextCablePage.page].map((row) => row._id))
        .size,
    ).toBe(65);
    expect(
      new Set(
        [...switchPage.page, ...nextSwitchPage.page].map((row) => row._id),
      ).size,
    ).toBe(65);
  });

  it("cursor-pages cabinet topology without exposing another tenant", async () => {
    const t = convexTest(schema, modules);
    const { adminId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Topology tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign topology tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      for (let index = 0; index < 65; index += 1) {
        await ctx.db.insert("cabinets", {
          tenantId,
          kind: index % 2 === 0 ? "tv" : "electricity",
          name: `Cabinet ${index}`,
          code: `CAB-${String(index).padStart(3, "0")}`,
          location: "Site",
          status: "operational",
        });
      }
      await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "tv",
        name: "Foreign cabinet",
        code: "CAB-FOREIGN",
        location: "Other",
        status: "operational",
      });
      return { adminId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.cabinets.topologyPage, {
      paginationOpts: { numItems: 500, cursor: null },
    });
    expect(first.page).toHaveLength(50);
    expect(first.page.some((cabinet) => cabinet.code === "CAB-FOREIGN")).toBe(
      false,
    );
    expect(first.page[0]).not.toHaveProperty("tenantId");
    expect(first.page[0]).not.toHaveProperty("photoStorageId");
    expect(first.page[0]).toMatchObject({
      kind: expect.any(String),
      name: expect.any(String),
      code: expect.any(String),
      location: expect.any(String),
      status: expect.any(String),
    });
    const second = await asAdmin.query(api.cabinets.topologyPage, {
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(15);
    expect(second.isDone).toBe(true);
    expect(
      new Set([...first.page, ...second.page].map((cabinet) => cabinet._id))
        .size,
    ).toBe(65);
  });

  it("cursor-pages suspended switch alerts within the tenant and denies unauthorized roles", async () => {
    const t = convexTest(schema, modules);
    const { adminId, collectorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Suspended switch tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign switch tenant",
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
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Switch client",
        address: "Test",
        code: "CL-SWITCH",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Switch cabinet",
        code: "EL-1",
        location: "Test",
        status: "operational",
      });
      for (let index = 0; index < 65; index += 1) {
        await ctx.db.insert("switches", {
          tenantId,
          clientId,
          cabinetId,
          code: `SW-${String(index).padStart(3, "0")}`,
          cableCode: `CB-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "suspended",
        });
      }
      await ctx.db.insert("switches", {
        tenantId,
        clientId,
        cabinetId,
        code: "SW-ACTIVE",
        cableCode: "CB-ACTIVE",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign switch client",
        address: "Elsewhere",
        code: "CL-FOREIGN",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "electricity",
        name: "Foreign cabinet",
        code: "EL-X",
        location: "Other",
        status: "operational",
      });
      await ctx.db.insert("switches", {
        tenantId: foreignTenantId,
        clientId: foreignClientId,
        cabinetId: foreignCabinetId,
        code: "SW-FOREIGN-SUSPENDED",
        cableCode: "CB-X",
        type: "10A",
        billingMode: "consumption",
        status: "suspended",
      });
      return { adminId, collectorId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    const first = await asAdmin.query(api.network.suspendedSwitchPage, {
      paginationOpts: { numItems: 500, cursor: null },
    });
    expect(first.page).toHaveLength(50);
    expect(first.page.every((row) => typeof row.cabinetId === "string")).toBe(
      true,
    );
    const second = await asAdmin.query(api.network.suspendedSwitchPage, {
      paginationOpts: { numItems: 50, cursor: first.continueCursor },
    });
    expect(second.page).toHaveLength(15);
    expect(second.isDone).toBe(true);
    expect(
      new Set([...first.page, ...second.page].map((row) => row._id)).size,
    ).toBe(65);
    await expect(
      t
        .withIdentity({ subject: collectorId })
        .query(api.network.suspendedSwitchPage, {
          paginationOpts: { numItems: 25, cursor: null },
        }),
    ).rejects.toThrow(/Forbidden/);
  });

  it("searches names and codes within the caller tenant and retains only authorized selected IDs", async () => {
    const t = convexTest(schema, modules);
    const {
      adminId,
      localClientId,
      foreignClientId,
      foreignAdminId,
      tenantId,
    } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Search tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign search tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const foreignAdminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId: foreignTenantId,
      });
      const localClientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Alice Local",
        address: "Test",
        code: "CL-ALICE",
        phone: "+9613111105",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Alice Foreign",
        address: "Other",
        code: "CL-OTHER",
        status: "active",
        balanceDue: 0,
        createdAt: 2,
      });
      return {
        adminId,
        localClientId,
        foreignClientId,
        foreignAdminId,
        tenantId,
      };
    });
    const asAdmin = t.withIdentity({ subject: adminId });

    const byName = await asAdmin.query(api.network.searchClientOptions, {
      q: "alice",
      selectedIds: [],
    });
    expect(byName.map((client) => client._id)).toContain(localClientId);
    expect(byName.map((client) => client._id)).not.toContain(foreignClientId);
    const byCode = await asAdmin.query(api.network.searchClientOptions, {
      q: "cl-ali",
      selectedIds: [],
    });
    expect(byCode.map((client) => client._id)).toContain(localClientId);
    const byPhone = await asAdmin.query(api.network.searchClientOptions, {
      q: "3111105",
      selectedIds: [],
    });
    expect(byPhone.map((client) => client._id)).toContain(localClientId);
    expect(byPhone[0]).toHaveProperty("phone", "+9613111105");
    const selected = await asAdmin.query(api.network.searchClientOptions, {
      q: "",
      selectedIds: [foreignClientId],
    });
    expect(selected).toEqual([]);

    const foreignTenantResults = await t
      .withIdentity({ subject: foreignAdminId })
      .query(api.network.searchClientOptions, {
        q: "alice",
        selectedIds: [localClientId],
      });
    expect(foreignTenantResults.map((client) => client._id)).toEqual([
      foreignClientId,
    ]);
    expect(foreignTenantResults.map((client) => client._id)).not.toContain(
      localClientId,
    );
    expect(tenantId).toBeDefined();
  });

  it("searches cabinet codes through a bounded kind-specific tenant index", async () => {
    const t = convexTest(schema, modules);
    const { adminId, foreignAdminId, firstTvId, foreignTvId } = await t.run(
      async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Cabinet search tenant",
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
        const foreignAdminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId: foreignTenantId,
        });
        let firstTvId: Id<"cabinets"> | undefined;
        for (let index = 0; index < 30; index += 1) {
          const tvId = await ctx.db.insert("cabinets", {
            tenantId,
            kind: "tv",
            name: `TV Cabinet ${index}`,
            code: `TV-${String(index).padStart(3, "0")}`,
            location: "Local",
            status: "operational",
          });
          await ctx.db.insert("cabinets", {
            tenantId,
            kind: "electricity",
            name: `Electric Cabinet ${index}`,
            // convex-test full-text search splits on spaces rather than the
            // punctuation tokenization used by the hosted Convex index.
            code: `EL ${String(index).padStart(3, "0")}`,
            location: "Local",
            status: "operational",
          });
          if (index === 0) firstTvId = tvId;
        }
        const foreignTvId = await ctx.db.insert("cabinets", {
          tenantId: foreignTenantId,
          kind: "tv",
          name: "Foreign TV cabinet",
          code: "TV-FOREIGN",
          location: "Other",
          status: "operational",
        });
        return { adminId, foreignAdminId, firstTvId, foreignTvId };
      },
    );
    if (!firstTvId || !foreignTvId)
      throw new Error("Test fixtures were not created");
    const asAdmin = t.withIdentity({ subject: adminId });

    const matches = await asAdmin.query(api.network.searchCabinetOptions, {
      q: "tv-",
      kind: "tv",
      selectedIds: [],
    });
    expect(matches).toHaveLength(20);
    expect(
      matches.every(
        (cabinet) =>
          cabinet.code.startsWith("TV-") &&
          cabinet.name.startsWith("TV Cabinet"),
      ),
    ).toBe(true);
    expect(matches.map((cabinet) => cabinet._id)).not.toContain(foreignTvId);

    const byName = await asAdmin.query(api.network.searchCabinetOptions, {
      q: "electric cabinet 7",
      kind: "electricity",
      selectedIds: [],
    });
    expect(byName.some((cabinet) => cabinet.code === "EL 007")).toBe(true);
    const byCodeFragment = await asAdmin.query(
      api.network.searchCabinetOptions,
      {
        q: "007",
        kind: "electricity",
        selectedIds: [],
      },
    );
    expect(byCodeFragment.some((cabinet) => cabinet.code === "EL 007")).toBe(
      true,
    );

    const selected = await asAdmin.query(api.network.searchCabinetOptions, {
      q: "",
      kind: "tv",
      selectedIds: [firstTvId],
    });
    expect(selected.map((cabinet) => cabinet._id)).toEqual([firstTvId]);
    expect(
      await asAdmin.query(api.network.searchCabinetOptions, {
        q: "",
        kind: "electricity",
        selectedIds: [firstTvId],
      }),
    ).toEqual([]);

    const foreignTenantResults = await t
      .withIdentity({ subject: foreignAdminId })
      .query(api.network.searchCabinetOptions, {
        q: "tv-",
        kind: "tv",
        selectedIds: [firstTvId],
      });
    expect(foreignTenantResults.map((cabinet) => cabinet._id)).toEqual([
      foreignTvId,
    ]);
  });

  it("searches bounded client-mapping candidates without loading tenant asset lists", async () => {
    const t = convexTest(schema, modules);
    const { adminId, collectorId, foreignAdminId, targetClientId } =
      await t.run(async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Client mapping tenant",
          createdAt: 1,
        });
        const foreignTenantId = await ctx.db.insert("tenants", {
          name: "Other mapping tenant",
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
        const foreignAdminId = await ctx.db.insert("users", {
          role: "tenant_admin",
          tenantId: foreignTenantId,
        });
        const targetClientId = await ctx.db.insert("clients", {
          tenantId,
          name: "Target client",
          address: "Target address",
          code: "CL-TARGET",
          status: "active",
          balanceDue: 0,
          createdAt: 1,
        });
        const ownerClientId = await ctx.db.insert("clients", {
          tenantId,
          name: "Current owner",
          address: "Owner address",
          code: "CL-OWNER",
          status: "active",
          balanceDue: 0,
          createdAt: 1,
        });
        const foreignClientId = await ctx.db.insert("clients", {
          tenantId: foreignTenantId,
          name: "Foreign owner",
          address: "Elsewhere",
          code: "CL-FOREIGN",
          status: "active",
          balanceDue: 0,
          createdAt: 2,
        });
        const cabinetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "Owner cabinet",
          code: "EL-OWNER",
          location: "Local",
          status: "operational",
        });
        const foreignCabinetId = await ctx.db.insert("cabinets", {
          tenantId: foreignTenantId,
          kind: "electricity",
          name: "Foreign cabinet",
          code: "EL-FOREIGN",
          location: "Other",
          status: "operational",
        });
        for (let index = 0; index < 125; index += 1) {
          await ctx.db.insert("switches", {
            tenantId,
            clientId: index % 10 === 0 ? targetClientId : ownerClientId,
            cabinetId,
            code: `MOVE-${String(index).padStart(3, "0")}`,
            cableCode: "CB-1",
            type: "10A",
            billingMode: "consumption",
            status: "active",
          });
        }
        await ctx.db.insert("switches", {
          tenantId: foreignTenantId,
          clientId: foreignClientId,
          cabinetId: foreignCabinetId,
          code: "MOVE-FOREIGN",
          cableCode: "CB-X",
          type: "10A",
          billingMode: "consumption",
          status: "active",
        });
        return { adminId, collectorId, foreignAdminId, targetClientId };
      });

    const candidates = await t
      .withIdentity({ subject: adminId })
      .query(api.network.clientMappingCandidates, {
        kind: "switch",
        clientId: targetClientId,
        search: "move-",
      });
    expect(candidates).toHaveLength(30);
    expect(
      candidates.every(
        (row) => row.kind === "switch" && row.currentCabinetCode === "EL-OWNER",
      ),
    ).toBe(true);
    expect(candidates.every((row) => row.clientName === "Current owner")).toBe(
      true,
    );
    expect(candidates.some((row) => row.code === "MOVE-FOREIGN")).toBe(false);
    await expect(
      t
        .withIdentity({ subject: foreignAdminId })
        .query(api.network.clientMappingCandidates, {
          kind: "switch",
          clientId: targetClientId,
        }),
    ).resolves.toEqual([]);
    await expect(
      t
        .withIdentity({ subject: collectorId })
        .query(api.network.clientMappingCandidates, {
          kind: "switch",
          clientId: targetClientId,
        }),
    ).rejects.toThrow(/Forbidden/);
  });

  it("denies unauthorized asset pages and client searches", async () => {
    const t = convexTest(schema, modules);
    const { collectorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Role tenant",
        createdAt: 1,
      });
      const collectorId = await ctx.db.insert("users", {
        role: "collector",
        tenantId,
      });
      return { collectorId };
    });
    const asCollector = t.withIdentity({ subject: collectorId });
    const paginationOpts = { numItems: 25, cursor: null };
    await expect(
      asCollector.query(api.network.tvCablePage, { paginationOpts }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asCollector.query(api.network.switchPage, { paginationOpts }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asCollector.query(api.cabinets.topologyPage, { paginationOpts }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asCollector.query(api.network.searchClientOptions, {
        q: "aa",
        selectedIds: [],
      }),
    ).rejects.toThrow(/Forbidden/);
    await expect(
      asCollector.query(api.network.searchCabinetOptions, {
        q: "tv",
        kind: "tv",
        selectedIds: [],
      }),
    ).rejects.toThrow(/Forbidden/);
  });

  it("finds cable and switch codes by suffix while preserving tenant and filter scope", async () => {
    const t = convexTest(schema, modules);
    const { adminId, cableId, switchId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Code suffix tenant",
        createdAt: 1,
      });
      const otherTenantId = await ctx.db.insert("tenants", {
        name: "Foreign code suffix tenant",
        createdAt: 2,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Local client",
        address: "Site",
        code: "CL-1",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "Local cabinet",
        code: "TV-1",
        location: "Site",
        status: "operational",
      });
      const cableId = await ctx.db.insert("tvCables", {
        tenantId,
        cabinetId,
        clientId,
        code: "TVC 000777",
        status: "active",
      });
      const switchId = await ctx.db.insert("switches", {
        tenantId,
        cabinetId,
        clientId,
        code: "SW 000777",
        cableCode: "CB-1",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      await ctx.db.insert("tvCables", {
        tenantId: otherTenantId,
        cabinetId,
        clientId,
        code: "TVC 000777",
        status: "active",
      });
      await ctx.db.insert("switches", {
        tenantId: otherTenantId,
        cabinetId,
        clientId,
        code: "SW 000777",
        cableCode: "CB-2",
        type: "10A",
        billingMode: "consumption",
        status: "active",
      });
      return { adminId, cableId, switchId };
    });
    const asAdmin = t.withIdentity({ subject: adminId });

    const cablePage = await asAdmin.query(api.network.tvCablePage, {
      search: "000777",
      status: "active",
      paginationOpts: { numItems: 25, cursor: null },
    });
    const switchPage = await asAdmin.query(api.network.switchPage, {
      search: "000777",
      status: "active",
      type: "10A",
      billingMode: "consumption",
      paginationOpts: { numItems: 25, cursor: null },
    });
    expect(cablePage.page.map((row) => row._id)).toEqual([cableId]);
    expect(switchPage.page.map((row) => row._id)).toEqual([switchId]);
    expect(cablePage.isDone).toBe(true);
    expect(switchPage.isDone).toBe(true);
  });

  it("fails closed on oversized legacy tenant-wide asset lists and suspended counts", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Legacy network bounds",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Network client",
        address: "Site",
        code: "CL-NETWORK",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      const tvCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "TV cabinet",
        code: "TV-BOUNDED",
        location: "Site",
        status: "operational",
      });
      const electricCabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Electric cabinet",
        code: "EL-BOUNDED",
        location: "Site",
        status: "operational",
      });
      for (let index = 0; index < 1_001; index += 1) {
        await ctx.db.insert("tvCables", {
          tenantId,
          clientId,
          cabinetId: tvCabinetId,
          code: `TV-B-${index}`,
          status: "active",
        });
        await ctx.db.insert("switches", {
          tenantId,
          clientId,
          cabinetId: electricCabinetId,
          code: `SW-B-${index}`,
          cableCode: `CB-B-${index}`,
          type: "10A",
          billingMode: "consumption",
          status: "suspended",
        });
      }
      return adminId;
    });
    const asAdmin = t.withIdentity({ subject: adminId });
    await expect(asAdmin.query(api.network.listTvCables, {})).rejects.toThrow(
      /safe 1,000-row limit/,
    );
    await expect(asAdmin.query(api.network.listSwitches, {})).rejects.toThrow(
      /safe 1,000-row limit/,
    );
    await expect(
      asAdmin.query(api.network.suspendedSwitchCounts, {}),
    ).rejects.toThrow(/1,000-row limit/);
  });
});
