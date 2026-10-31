// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture(count = 205) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", { name: "Tenant", createdAt: 1 });
    const operatorId = await ctx.db.insert("users", { role: "office_operator", tenantId });
    const fieldId = await ctx.db.insert("users", { role: "field_operator", tenantId });
    const templateId = await ctx.db.insert("messageTemplates", {
      tenantId,
      name: "Reminder",
      body: "Hello {{name}}",
      createdAt: 1,
    });
    for (let index = 1; index <= count; index++) {
      await ctx.db.insert("clients", {
        tenantId,
        code: `CL-${String(index).padStart(6, "0")}`,
        name: index <= 4 ? "UniqueTarget" : `Client ${index}`,
        family: index === 1 ? "UniqueTarget" : "Audience",
        address: "Test address",
        status: "active",
        ...(index % 2 === 0 ? { phone: "+96170123456" } : {}),
        balanceDue: 0,
        createdAt: index,
      });
    }
    return { operatorId, fieldId, templateId };
  });
  return { t, ids };
}

async function finishScheduled(t: ReturnType<typeof convexTest>) {
  const providerEnv = [
    "WHATSAPP_PHONE_NUMBER_ID", "WA_PHONE_NUMBER_ID",
    "WHATSAPP_ACCESS_TOKEN", "WA_ACCESS_TOKEN",
    "WHATSAPP_FROM_NUMBER", "WA_FROM_NUMBER",
  ] as const;
  for (const key of providerEnv) vi.stubEnv(key, "");
  vi.useFakeTimers();
  try {
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
}

describe("WhatsApp reminder audiences", () => {
  it("previews the active audience independently of the loaded client page", async () => {
    const { t, ids } = await fixture();
    const operator = t.withIdentity({ subject: ids.operatorId });

    await expect(operator.query(api.whatsapp.reminderAudiencePreview, {
      audience: "all",
    })).resolves.toMatchObject({ count: 205, exact: true });
  });

  it("reports a lower bound for a large filtered preview without limiting the send", async () => {
    const { t, ids } = await fixture();
    const operator = t.withIdentity({ subject: ids.operatorId });

    await expect(operator.query(api.whatsapp.reminderAudiencePreview, {
      audience: "filtered",
      search: "CL-000",
    })).resolves.toMatchObject({ count: 201, exact: false });

    await expect(operator.query(api.whatsapp.reminderAudiencePreview, {
      audience: "filtered",
      search: "CL-00000",
    })).resolves.toMatchObject({ count: 9, exact: true });
  });

  it("denies audience counts and run creation to roles without client-management access", async () => {
    const { t, ids } = await fixture();
    const field = t.withIdentity({ subject: ids.fieldId });
    await expect(field.query(api.whatsapp.reminderAudiencePreview, { audience: "all" }))
      .rejects.toThrow(/forbidden/i);
    await expect(field.mutation(api.whatsapp.startReminderRun, {
      templateId: ids.templateId,
      audience: "all",
    })).rejects.toThrow(/forbidden/i);
  });

  it("processes every active recipient above 200 in resumable batches", async () => {
    const { t, ids } = await fixture();
    const operator = t.withIdentity({ subject: ids.operatorId });
    const runId = await operator.mutation(api.whatsapp.startReminderRun, {
      templateId: ids.templateId,
      audience: "all",
    });

    await finishScheduled(t);

    const state = await t.run(async (ctx) => ({
      logs: await ctx.db.query("messageLog").collect(),
      run: await ctx.db.get(runId),
    }));
    expect(state.logs).toHaveLength(205);
    expect(state.logs.filter((row) => row.status === "sent")).toHaveLength(102);
    expect(state.logs.filter((row) => row.status === "skipped")).toHaveLength(103);
    expect(state.run).toMatchObject({
      status: "completed",
      scanned: 205,
      queued: 102,
      skipped: 103,
      delivered: 102,
      failed: 0,
    });
  }, 30_000);

  it("processes the complete filtered server-side match set and deduplicates name/family matches", async () => {
    const { t, ids } = await fixture(25);
    const operator = t.withIdentity({ subject: ids.operatorId });
    const runId = await operator.mutation(api.whatsapp.startReminderRun, {
      templateId: ids.templateId,
      audience: "filtered",
      filteredSearch: "UniqueTarget",
    });

    await finishScheduled(t);
    const result = await operator.query(api.whatsapp.reminderRunStatus, { runId });
    expect(result).toMatchObject({ status: "completed", scanned: 5, queued: 2, skipped: 2, delivered: 2 });
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("messageLog").withIndex("by_reminder_run", (q) => q.eq("reminderRunId", runId)).collect();
      expect(rows).toHaveLength(4);
      expect(new Set(rows.map((row) => row.clientId)).size).toBe(4);
    });
  }, 30_000);

  it("rejects a foreign individual client before creating a run or log", async () => {
    const { t, ids } = await fixture(0);
    const foreignClientId = await t.run(async (ctx) => {
      const tenantId = await ctx.db.insert("tenants", { name: "Foreign", createdAt: 2 });
      return await ctx.db.insert("clients", {
        tenantId, code: "CL-FOREIGN", name: "Foreign", address: "Other", status: "active", balanceDue: 0, createdAt: 2,
      });
    });
    const operator = t.withIdentity({ subject: ids.operatorId });
    await expect(operator.mutation(api.whatsapp.startReminderRun, {
      templateId: ids.templateId,
      audience: "individual",
      clientIds: [foreignClientId],
    })).rejects.toThrow(/unavailable/i);
    await t.run(async (ctx) => {
      expect(await ctx.db.query("reminderRuns").collect()).toHaveLength(0);
      expect(await ctx.db.query("messageLog").collect()).toHaveLength(0);
    });
  });

  it("stops queued work when the tenant is archived before dispatch", async () => {
    const { t, ids } = await fixture(5);
    const operator = t.withIdentity({ subject: ids.operatorId });
    const runId = await operator.mutation(api.whatsapp.startReminderRun, {
      templateId: ids.templateId,
      audience: "all",
    });
    await t.run(async (ctx) => {
      const user = await ctx.db.get(ids.operatorId);
      if (!user?.tenantId) throw new Error("Missing test tenant");
      await ctx.db.patch(user.tenantId, { archived: true });
    });

    await finishScheduled(t);
    await t.run(async (ctx) => {
      expect(await ctx.db.get(runId)).toMatchObject({ status: "failed" });
      expect(await ctx.db.query("messageLog").collect()).toHaveLength(0);
    });
  });
});
