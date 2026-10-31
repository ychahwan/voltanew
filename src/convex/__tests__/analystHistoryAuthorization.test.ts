// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("AI Analyst history authorization", () => {
  it("limits run history to tenant admins in their own active tenant", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
      const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
      const office = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
      const collector = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
      const customer = await ctx.db.insert("users", { role: "customer", tenantId: tenantA });
      const runA = await ctx.db.insert("analystRuns", {
        tenantId: tenantA,
        question: "Tenant A question",
        status: "done",
        answer: "Tenant A answer",
        startedBy: adminA,
        createdAt: 10,
      });
      const runB = await ctx.db.insert("analystRuns", {
        tenantId: tenantB,
        question: "Tenant B question",
        status: "done",
        answer: "Tenant B answer",
        startedBy: adminB,
        createdAt: 20,
      });
      return { adminA, office, collector, customer, runA, runB };
    });

    await expect(t.query(api.analyst.listRuns, {})).rejects.toThrow(/not authenticated/i);
    for (const userId of [ids.office, ids.collector, ids.customer]) {
      await expect(t.withIdentity({ subject: userId }).query(api.analyst.listRuns, {}))
        .rejects.toThrow(/admins only/i);
    }

    const tenantRuns = await t.withIdentity({ subject: ids.adminA }).query(api.analyst.listRuns, {});
    expect(tenantRuns.map((run) => run._id)).toEqual([ids.runA]);
    expect(tenantRuns.some((run) => run.question.includes("Tenant B"))).toBe(false);
  });

  it("allows deletion only for a same-tenant run and preserves foreign history", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
      const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
      const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
      const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });
      const office = await ctx.db.insert("users", { role: "office_operator", tenantId: tenantA });
      const runA = await ctx.db.insert("analystRuns", {
        tenantId: tenantA,
        question: "Tenant A question",
        status: "done",
        startedBy: adminA,
        createdAt: 10,
      });
      const runB = await ctx.db.insert("analystRuns", {
        tenantId: tenantB,
        question: "Tenant B question",
        status: "done",
        startedBy: adminB,
        createdAt: 20,
      });
      return { adminA, office, runA, runB };
    });

    await expect(t.mutation(api.analyst.deleteRun, { id: ids.runA }))
      .rejects.toThrow(/not authenticated/i);
    await expect(t.withIdentity({ subject: ids.office }).mutation(api.analyst.deleteRun, { id: ids.runA }))
      .rejects.toThrow(/admins only/i);
    await expect(t.withIdentity({ subject: ids.adminA }).mutation(api.analyst.deleteRun, { id: ids.runB }))
      .rejects.toThrow(/not found/i);
    await t.withIdentity({ subject: ids.adminA }).mutation(api.analyst.deleteRun, { id: ids.runA });

    await t.run(async (ctx) => {
      expect(await ctx.db.get(ids.runA)).toBeNull();
      expect(await ctx.db.get(ids.runB)).not.toBeNull();
    });
  });
});
