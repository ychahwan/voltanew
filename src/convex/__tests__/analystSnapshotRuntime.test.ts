// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

describe("AI Analyst bounded snapshot query", () => {
  it("atomically allows only one recent answering run per user, not per tenant", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, firstUserId, secondUserId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst concurrency tenant", createdAt: 1 });
      const firstUserId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const secondUserId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      return { tenantId, firstUserId, secondUserId };
    });
    const createFirstRun = () => t.mutation(internal.analyst.createRun, {
      tenantId,
      userId: firstUserId,
      question: "Review collections",
    });

    const concurrentStarts = await Promise.allSettled([createFirstRun(), createFirstRun()]);
    expect(concurrentStarts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(concurrentStarts.filter((result) => result.status === "rejected")).toHaveLength(1);

    const firstRunId = concurrentStarts.find((result) => result.status === "fulfilled");
    expect(firstRunId?.status).toBe("fulfilled");
    if (firstRunId?.status !== "fulfilled") throw new Error("Expected one analysis run to start");
    await expect(t.mutation(internal.analyst.createRun, {
      tenantId,
      userId: firstUserId,
      question: "Start a duplicate",
    })).rejects.toThrow(/already have an analysis running/i);

    await expect(t.mutation(internal.analyst.createRun, {
      tenantId,
      userId: secondUserId,
      question: "Independent admin analysis",
    })).resolves.toBeTruthy();
    await expect(t.query(internal.analyst.hasActiveRunForUser, {
      tenantId,
      userId: firstUserId,
      maxAgeMs: 60_000,
    })).resolves.toBe(true);
  });

  it("stops internal data reads and new analysis runs after workspace deletion starts", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, userId, clientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const clientId = await ctx.db.insert("clients", {
        tenantId,
        name: "Private customer",
        address: "Private address",
        code: "CL-001",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      return { tenantId, userId, clientId };
    });

    await expect(t.query(internal.analyst.collectPage, {
      tenantId,
      table: "clients",
      numItems: 10,
    })).resolves.toMatchObject({ docs: [{ _id: clientId }] });

    await t.run(async (ctx) => {
      await ctx.db.patch(tenantId, { deletionStartedAt: 2, archived: true });
    });

    await expect(t.query(internal.analyst.collectPage, {
      tenantId,
      table: "clients",
      numItems: 10,
    })).rejects.toThrow(/archived or being permanently deleted/i);
    await expect(t.query(internal.analyst.queryPage, {
      tenantId,
      spec: { resource: "clients", filters: { "clients.status": "active" } },
    })).rejects.toThrow(/archived or being permanently deleted/i);
    await expect(t.query(internal.analyst.resolveQueryLabels, {
      tenantId,
      table: "clients",
      ids: [clientId],
    })).rejects.toThrow(/archived or being permanently deleted/i);
    await expect(t.query(internal.analyst.runContext, { tenantId }))
      .rejects.toThrow(/archived or being permanently deleted/i);
    await expect(t.mutation(internal.analyst.createRun, {
      tenantId,
      userId,
      question: "Summarize the workspace",
    })).rejects.toThrow(/archived or deleting workspace/i);
  });

  it("does not heartbeat or persist a late answer after workspace deletion starts", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, userId, runId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const userId = await ctx.db.insert("users", { role: "tenant_admin", tenantId });
      const runId = await ctx.db.insert("analystRuns", {
        tenantId,
        question: "Question",
        status: "answering",
        startedBy: userId,
        createdAt: 1,
      });
      return { tenantId, userId, runId };
    });

    await t.run(async (ctx) => {
      await ctx.db.patch(tenantId, { deletionStartedAt: 2, archived: true });
    });
    await t.mutation(internal.analyst.heartbeat, { runId });
    await t.withIdentity({ subject: userId }).mutation(internal.analyst.updateRunStatus, {
      runId,
      answer: "Late answer containing workspace data",
    });

    const run = await t.run((ctx) => ctx.db.get(runId));
    expect(run).toMatchObject({ status: "answering" });
    expect(run?.answer).toBeUndefined();
    expect(run?.updatedAt).toBeUndefined();
  });

  it("uses tenant-indexed pages and returns only the resource allowlist", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      for (let index = 0; index < 260; index += 1) {
        await ctx.db.insert("clients", index === 0 ? {
          tenantId,
          name: "Private customer name",
          phone: "+15550000001",
          address: "Private address",
          code: "CL-001",
          status: "active",
          waived: false,
          balanceDue: 12_345,
          createdAt: 3,
        } : {
          tenantId,
          name: `Private customer ${index}`,
          address: "Private address",
          code: `CL-${index + 1}`,
          status: "active",
          balanceDue: 0,
          createdAt: index + 3,
        });
      }
      await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign customer",
        address: "Foreign address",
        code: "CL-002",
        status: "active",
        balanceDue: 0,
        createdAt: 4,
      });
      return tenantId;
    });

    const page = await t.query(internal.analyst.collectPage, {
      tenantId,
      table: "clients",
      numItems: 2_000,
    });

    expect(page.docs).toHaveLength(250);
    expect(page.docs[0]).toMatchObject({
      tenantId,
      code: "CL-001",
      status: "active",
      waived: false,
    });
    expect(page.docs[0]).not.toHaveProperty("name");
    expect(page.docs[0]).not.toHaveProperty("phone");
    expect(page.docs[0]).not.toHaveProperty("address");
    expect(page.docs[0]).not.toHaveProperty("balanceDue");
    expect(page.isDone).toBe(false);
    const next = await t.query(internal.analyst.collectPage, {
      tenantId,
      table: "clients",
      cursor: page.continueCursor,
      numItems: 2_000,
    });
    expect(next.docs).toHaveLength(10);
    expect(next.isDone).toBe(true);
  });

  it("returns only AI workflow settings and excludes unrelated tenant secrets", async () => {
    const t = convexTest(schema, modules);
    const tenantId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      await ctx.db.insert("settings", {
        tenantId,
        currency: "USD",
        defaultCablePrice: 500,
        stationStatus: "operational",
        aiProvider: "openai",
        openaiApiKey: "test-openai-key",
        openaiBaseUrl: "https://api.openai.com/v1",
        aiModel: "gpt-test",
        aiPromptExtra: "Keep summaries concise",
        zones: ["North"],
        vatEnabled: true,
        vatRatePercent: 11,
        whatsappAccessToken: "test-whatsapp-secret",
        usdToLbpRate: 90_000,
      });
      return tenantId;
    });

    const context = await t.query(internal.analyst.runContext, { tenantId });
    expect(context.settings).toMatchObject({
      aiProvider: "openai",
      openaiApiKey: "test-openai-key",
      openaiBaseUrl: "https://api.openai.com/v1",
      aiModel: "gpt-test",
      aiPromptExtra: "Keep summaries concise",
      currency: "USD",
      zones: ["North"],
      vatEnabled: true,
      vatRatePercent: 11,
    });
    expect(context.settings).not.toHaveProperty("whatsappAccessToken");
    expect(context.settings).not.toHaveProperty("usdToLbpRate");
  });

  it("uses selective tenant indexes for detail queries and excludes foreign rows", async () => {
    const t = convexTest(schema, modules);
    const { tenantId, foreignTenantId, foreignClientId } = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Analyst tenant", createdAt: 1 });
      const foreignTenantId = await ctx.db.insert("tenants", { name: "Foreign tenant", createdAt: 2 });
      for (let index = 0; index < 260; index += 1) {
        await ctx.db.insert("clients", {
          tenantId,
          name: `Private customer ${index}`,
          address: "Private address",
          code: `CL-${String(index).padStart(4, "0")}`,
          status: index % 2 === 0 ? "active" : "suspended",
          balanceDue: 0,
          createdAt: index + 1,
        });
      }
      const foreignClientId = await ctx.db.insert("clients", {
        tenantId: foreignTenantId,
        name: "Foreign customer",
        address: "Foreign address",
        code: "CL-0000",
        status: "active",
        balanceDue: 0,
        createdAt: 1,
      });
      return { tenantId, foreignTenantId, foreignClientId };
    });

    const first = await t.query(internal.analyst.queryPage, {
      tenantId,
      spec: { resource: "clients", filters: { "clients.status": "active" } },
    });
    expect(first.docs).toHaveLength(130);
    expect(first.docs.every((doc) => doc.tenantId === tenantId)).toBe(true);
    expect(first.docs.every((doc) => doc.status === "active")).toBe(true);
    expect(first.docs[0]).not.toHaveProperty("name");
    expect(first.isDone).toBe(true);

    const boundedPage = await t.query(internal.analyst.queryPage, {
      tenantId,
      spec: { resource: "clients", filters: { "clients.status": "active" } },
      pageSize: 2,
    });
    expect(boundedPage.docs).toHaveLength(2);
    expect(boundedPage.isDone).toBe(false);

    const exactCode = await t.query(internal.analyst.queryPage, {
      tenantId,
      spec: { resource: "clients", filters: { "clients.code": "CL-0000" } },
    });
    expect(exactCode.docs).toHaveLength(1);
    expect(exactCode.docs[0]?.tenantId).toBe(tenantId);

    const labels = await t.query(internal.analyst.resolveQueryLabels, {
      tenantId,
      table: "clients",
      ids: [String(exactCode.docs[0]?._id), String(foreignClientId)],
    });
    expect(labels).toEqual([{ id: String(exactCode.docs[0]?._id), label: "CL-0000" }]);

    await expect(t.query(internal.analyst.queryPage, {
      tenantId,
      spec: { resource: "clients", filters: { "clients.status": { ne: "archived" } } },
    })).rejects.toThrow(/exact indexed scope/);
    expect(foreignTenantId).not.toBe(tenantId);
  });
});
