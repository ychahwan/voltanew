// @vitest-environment edge-runtime
import aggregate from "@convex-dev/aggregate/test";
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("treats office-authored cabinet codes as untrusted text in administrator topology responses", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "cabinetCounts");
  const { officeId, adminId, otherAdminId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "A", createdAt: 1 });
    const otherTenantId = await ctx.db.insert("tenants", { name: "B", createdAt: 1 });
    return {
      officeId: await ctx.db.insert("users", { role: "office_operator", tenantId }),
      adminId: await ctx.db.insert("users", { role: "tenant_admin", tenantId }),
      otherAdminId: await ctx.db.insert("users", { role: "tenant_admin", tenantId: otherTenantId }),
    };
  });
  const office = t.withIdentity({ subject: officeId });
  const parentId = await office.mutation(api.cabinets.create, {
    kind: "electricity", name: "Parent", code: "ROOT", location: "Test",
    gpsLat: 33.9, gpsLng: 35.5,
  });
  const code = "<IMG SRC=X ONERROR=&#97;&#108;&#101;&#114;&#116;&#40;&#49;&#41;>";
  const childId = await office.mutation(api.cabinets.create, {
    kind: "electricity", name: "Child", code, location: "Test",
    parentCabinetId: parentId, gpsLat: 33.91, gpsLng: 35.51,
  });
  const args = { paginationOpts: { cursor: null, numItems: 50 } };
  const topology = await t.withIdentity({ subject: adminId }).query(api.cabinets.topologyPage, args);
  expect(topology.page.find((row) => row._id === childId)).toMatchObject({ code, parentCabinetId: parentId });
  const otherTopology = await t.withIdentity({ subject: otherAdminId }).query(api.cabinets.topologyPage, args);
  expect(otherTopology.page).toEqual([]);
});
