// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("AI Analyst stale-run reaper authorization", () => {
  it("requires an authenticated tenant or platform administrator", async () => {
    const t = convexTest(schema, modules);
    const { officeId, collectorId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Analyst tenant",
        createdAt: Date.now(),
      });
      const officeId = await ctx.db.insert("users", {
        role: "office_operator",
        tenantId,
      });
      const collectorId = await ctx.db.insert("users", {
        role: "collector",
        tenantId,
      });
      return { officeId, collectorId };
    });

    await expect(t.mutation(api.analyst.reapStaleRuns, {})).rejects.toThrow(
      /not authenticated/i,
    );
    await expect(
      t.withIdentity({ subject: officeId }).mutation(api.analyst.reapStaleRuns, {}),
    ).rejects.toThrow(/admins only/i);
    await expect(
      t.withIdentity({ subject: collectorId }).mutation(api.analyst.reapStaleRuns, {}),
    ).rejects.toThrow(/admins only/i);
  });

  it("only reaps stale answering runs in the authenticated tenant scope", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    const records = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", {
        name: "Analyst tenant",
        createdAt: now,
      });
      const foreignTenantId = await ctx.db.insert("tenants", {
        name: "Foreign tenant",
        createdAt: now,
      });
      const adminId = await ctx.db.insert("users", {
        role: "tenant_admin",
        tenantId,
      });
      const platformId = await ctx.db.insert("users", {
        role: "platform_admin",
      });
      const scopedPlatformId = await ctx.db.insert("users", {
        role: "platform_admin",
        tenantId: foreignTenantId,
      });
      const foreignRunId = await ctx.db.insert("analystRuns", {
        tenantId: foreignTenantId,
        question: "Foreign question",
        status: "answering",
        startedBy: adminId,
        createdAt: now - 60 * 60 * 1000,
        updatedAt: now - 60 * 60 * 1000,
      });
      const staleRunId = await ctx.db.insert("analystRuns", {
        tenantId,
        question: "Stale question",
        status: "answering",
        startedBy: adminId,
        createdAt: now - 60 * 60 * 1000,
        updatedAt: now - 60 * 60 * 1000,
      });
      const freshRunId = await ctx.db.insert("analystRuns", {
        tenantId,
        question: "Fresh question",
        status: "answering",
        startedBy: adminId,
        createdAt: now - 60 * 60 * 1000,
        updatedAt: now - 60 * 1000,
      });
      const completedRunId = await ctx.db.insert("analystRuns", {
        tenantId,
        question: "Completed question",
        status: "done",
        startedBy: adminId,
        createdAt: now - 60 * 60 * 1000,
        updatedAt: now - 60 * 60 * 1000,
      });
      return {
        tenantId,
        foreignTenantId,
        adminId,
        platformId,
        scopedPlatformId,
        foreignRunId,
        staleRunId,
        freshRunId,
        completedRunId,
      };
    });

    await expect(
      t.withIdentity({ subject: records.adminId }).mutation(api.analyst.reapStaleRuns, {}),
    ).resolves.toEqual({ reaped: 1 });

    const afterTenantAdmin = await t.run(async (ctx) => ({
      foreign: await ctx.db.get(records.foreignRunId),
      stale: await ctx.db.get(records.staleRunId),
      fresh: await ctx.db.get(records.freshRunId),
      completed: await ctx.db.get(records.completedRunId),
    }));
    expect(afterTenantAdmin.foreign?.status).toBe("answering");
    expect(afterTenantAdmin.stale).toMatchObject({
      status: "error",
      error: expect.stringMatching(/interrupted/i),
    });
    expect(afterTenantAdmin.fresh?.status).toBe("answering");
    expect(afterTenantAdmin.completed?.status).toBe("done");

    await expect(
      t.withIdentity({ subject: records.platformId }).mutation(api.analyst.reapStaleRuns, {}),
    ).resolves.toEqual({ reaped: 0 });
    const afterTenantlessPlatformAdmin = await t.run((ctx) =>
      ctx.db.get(records.foreignRunId),
    );
    expect(afterTenantlessPlatformAdmin?.status).toBe("answering");

    await expect(
      t.withIdentity({ subject: records.scopedPlatformId }).mutation(
        api.analyst.reapStaleRuns,
        {},
      ),
    ).resolves.toEqual({ reaped: 1 });
    const afterScopedPlatformAdmin = await t.run((ctx) =>
      ctx.db.get(records.foreignRunId),
    );
    expect(afterScopedPlatformAdmin).toMatchObject({ status: "error" });
  });
});
