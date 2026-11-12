// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

describe("cabinet hierarchy validation", () => {
  it("rejects an upstream cabinet from a different cabinet type", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { adminId, childId, parentId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const childId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Electricity",
        code: "EL-CHILD",
        location: "Station",
        status: "operational",
      });
      const parentId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "tv",
        name: "TV",
        code: "TV-PARENT",
        location: "Station",
        status: "operational",
      });
      return { adminId, childId, parentId };
    });
    await expect(
      t
        .withIdentity({ subject: adminId })
        .mutation(api.cabinets.update, {
          id: childId,
          parentCabinetId: parentId,
        }),
    ).rejects.toThrow(/same type/);
    const unchanged = await t.run((ctx) => ctx.db.get(childId));
    expect(unchanged?.parentCabinetId).toBeUndefined();
  });

  it("fails closed when a parent cycle is beyond the safe ancestry check", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { adminId, targetId, proposedParentId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const targetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Target",
        code: "CAB-TARGET",
        location: "Station",
        status: "operational",
      });
      const ancestors: Id<"cabinets">[] = [];
      for (let index = 0; index < 52; index += 1) {
        ancestors.push(
          await ctx.db.insert("cabinets", {
            tenantId,
            kind: "electricity",
            name: `Ancestor ${index}`,
            code: `CAB-${index}`,
            location: "Station",
            status: "operational",
          }),
        );
      }
      for (let index = 0; index < 51; index += 1) {
        await ctx.db.patch(ancestors[index], {
          parentCabinetId: ancestors[index + 1],
        });
      }
      await ctx.db.patch(ancestors[51], { parentCabinetId: targetId });
      return { adminId, targetId, proposedParentId: ancestors[0] };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.cabinets.update, {
        id: targetId,
        parentCabinetId: proposedParentId,
      }),
    ).rejects.toThrow(/too deep to validate safely/);
    const unchanged = await t.run((ctx) => ctx.db.get(targetId));
    expect(unchanged?.parentCabinetId).toBeUndefined();
  });

  it("does not delete a cabinet while a child cabinet references it", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { adminId, parentId, childId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const parentId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Parent",
        code: "CAB-PARENT",
        location: "Station",
        status: "operational",
      });
      const childId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Child",
        code: "CAB-CHILD",
        location: "Station",
        status: "operational",
        parentCabinetId: parentId,
      });
      return { adminId, parentId, childId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.cabinets.remove, {
        id: parentId,
      }),
    ).rejects.toThrow(/child cabinets/);
    await expect(t.run((ctx) => ctx.db.get(parentId))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(childId))).resolves.toMatchObject({
      parentCabinetId: parentId,
    });
  });

  it("preserves internal notes by refusing to hard-delete their cabinet", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { adminId, cabinetId, noteId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant with internal notes",
        createdAt: 1,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Documented cabinet",
        code: "CAB-NOTE-RETENTION",
        location: "Station",
        status: "operational",
      });
      const noteId = await ctx.db.insert("internalNotes", {
        tenantId,
        cabinetId,
        body: "Keep this maintenance history",
        createdAt: 1,
        createdBy: adminId,
      });
      return { adminId, cabinetId, noteId };
    });

    await expect(
      t.withIdentity({ subject: adminId }).mutation(api.cabinets.remove, {
        id: cabinetId,
      }),
    ).rejects.toThrow(/internal notes.*retained/i);

    await expect(t.run((ctx) => ctx.db.get(cabinetId))).resolves.not.toBeNull();
    await expect(t.run((ctx) => ctx.db.get(noteId))).resolves.toMatchObject({
      body: "Keep this maintenance history",
      cabinetId,
    });
  });

  it.each([
    "office_operator",
    "field_operator",
    "collector",
    "customer",
  ] as const)(
    "denies cabinet removal to %s before deleting tenant data",
    async (role) => {
      const t = convexTest(schema, modules);
      aggregate.register(t, "cabinetCounts");
      const { userId, cabinetId } = await t.run(async (ctx) => {
        const tenantId = await ctx.db.insert("tenants", {
          name: "Tenant A",
          createdAt: 1,
        });
        const userId = await ctx.db.insert("users", { role, tenantId });
        const cabinetId = await ctx.db.insert("cabinets", {
          tenantId,
          kind: "electricity",
          name: "Protected",
          code: "CAB-PROTECTED",
          location: "Station",
          status: "operational",
        });
        return { userId, cabinetId };
      });

      await expect(
        t.withIdentity({ subject: userId }).mutation(api.cabinets.remove, {
          id: cabinetId,
        }),
      ).rejects.toThrow(/only admins/);
      await expect(
        t.run((ctx) => ctx.db.get(cabinetId)),
      ).resolves.not.toBeNull();
    },
  );

  it("does not let a platform admin remove a cabinet outside the active tenant", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { platformAdminId, foreignCabinetId } = await t.run(async (ctx) => {
      const activeTenantId = await ctx.db.insert("tenants", {
        name: "Active tenant",
        createdAt: 1,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign tenant",
        createdAt: 2,
      });
      const platformAdminId = await ctx.db.insert("users", {
        role: "platform_admin",
        tenantId: activeTenantId,
      });
      const foreignCabinetId = await ctx.db.insert("cabinets", {
        tenantId: foreignTenantId,
        kind: "electricity",
        name: "Foreign",
        code: "CAB-FOREIGN",
        location: "Other station",
        status: "operational",
      });
      return { platformAdminId, foreignCabinetId };
    });

    await expect(
      t
        .withIdentity({ subject: platformAdminId })
        .mutation(api.cabinets.remove, {
          id: foreignCabinetId,
        }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      t.run((ctx) => ctx.db.get(foreignCabinetId)),
    ).resolves.not.toBeNull();
  });

  it("allows field operators to report status but not edit cabinet metadata", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { fieldOperatorId, cabinetId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Tenant A",
        createdAt: 1,
      });
      const fieldOperatorId = await ctx.db.insert("users", {
        role: "field_operator",
        tenantId,
      });
      const cabinetId = await ctx.db.insert("cabinets", {
        tenantId,
        kind: "electricity",
        name: "Field cabinet",
        code: "CAB-FIELD",
        location: "Station",
        status: "operational",
      });
      return { fieldOperatorId, cabinetId };
    });
    const asFieldOperator = t.withIdentity({ subject: fieldOperatorId });

    await expect(
      asFieldOperator.mutation(api.cabinets.update, {
        id: cabinetId,
        status: "offline",
      }),
    ).resolves.toBeNull();
    await expect(
      asFieldOperator.mutation(api.cabinets.update, {
        id: cabinetId,
        name: "Renamed",
      }),
    ).rejects.toThrow(/Forbidden/);
    await expect(t.run((ctx) => ctx.db.get(cabinetId))).resolves.toMatchObject({
      name: "Field cabinet",
      status: "offline",
    });
  });

  it("allows office operators to update metadata only in their active tenant", async () => {
    const t = convexTest(schema, modules);
    aggregate.register(t, "cabinetCounts");
    const { officeOperatorId, cabinetId, foreignCabinetId } = await t.run(
      async (ctx) => {
        const tenantA = await ctx.db.insert("tenants", {
          name: "Tenant A",
          createdAt: 1,
        });
        const tenantB = await ctx.db.insert("tenants", {
          name: "Tenant B",
          createdAt: 2,
        });
        const officeOperatorId = await ctx.db.insert("users", {
          role: "office_operator",
          tenantId: tenantA,
        });
        const cabinetId = await ctx.db.insert("cabinets", {
          tenantId: tenantA,
          kind: "tv",
          name: "Office cabinet",
          code: "CAB-OFFICE",
          location: "Station A",
          status: "operational",
        });
        const foreignCabinetId = await ctx.db.insert("cabinets", {
          tenantId: tenantB,
          kind: "tv",
          name: "Foreign cabinet",
          code: "CAB-FOREIGN",
          location: "Station B",
          status: "operational",
        });
        return { officeOperatorId, cabinetId, foreignCabinetId };
      },
    );
    const asOfficeOperator = t.withIdentity({ subject: officeOperatorId });

    await expect(
      asOfficeOperator.mutation(api.cabinets.update, {
        id: cabinetId,
        zone: "North",
      }),
    ).resolves.toBeNull();
    await expect(
      asOfficeOperator.mutation(api.cabinets.update, {
        id: foreignCabinetId,
        zone: "Other",
      }),
    ).rejects.toThrow(/wrong tenant/);
    await expect(
      t.run(async (ctx) =>
        Promise.all([ctx.db.get(cabinetId), ctx.db.get(foreignCabinetId)]),
      ),
    ).resolves.toEqual([
      expect.objectContaining({ zone: "North" }),
      expect.not.objectContaining({ zone: "Other" }),
    ]);
  });
});
