// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import aggregate from "@convex-dev/aggregate/test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { countTenantReadingPeriod } from "../overviewAggregates";

it("atomically creates one reading and updates the period rollup on concurrent AI approvals", async () => {
  const t = convexTest(schema, modules);
  aggregate.register(t, "readingPeriodCounts");
  const { userId, tenantId, uploadId, switchId } = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "AI approval tenant",
      createdAt: 1,
    });
    const userId = await ctx.db.insert("users", {
      role: "tenant_admin",
      tenantId,
    });
    const clientId = await ctx.db.insert("clients", {
      tenantId,
      name: "Reading client",
      address: "Test",
      code: "CL-AI-APPROVAL",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "Reading cabinet",
      code: "EL-AI-APPROVAL",
      location: "Test",
      status: "operational",
    });
    const switchId = await ctx.db.insert("switches", {
      tenantId,
      cabinetId,
      clientId,
      code: "SW-AI-APPROVAL",
      cableCode: "CB-AI-APPROVAL",
      type: "10A",
      billingMode: "consumption",
      status: "active",
    });
    const storageId = await ctx.storage.store(
      new Blob(["meter photo"], { type: "image/jpeg" }),
    );
    const uploadId = await ctx.db.insert("uploads", {
      tenantId,
      cabinetId,
      year: 2026,
      month: 10,
      storageId,
      mimeType: "image/jpeg",
      status: "review",
      uploadedBy: userId,
      readingsCreated: 0,
      proposals: [{
        switchId,
        switchCode: "SW-AI-APPROVAL",
        meterValue: 125,
        confidence: 0.95,
        status: "pending",
      }],
      createdAt: 1,
    });
    return { userId, tenantId, uploadId, switchId };
  });

  const operator = t.withIdentity({ subject: userId });
  const attempts = await Promise.allSettled([
    operator.mutation(api.aiReading.approveAiProposal, { uploadId, switchId }),
    operator.mutation(api.aiReading.approveAiProposal, { uploadId, switchId }),
  ]);

  expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
  expect(await t.run((ctx) => ctx.db.query("readings").collect())).toHaveLength(1);
  expect(await t.run(async (ctx) =>
    await countTenantReadingPeriod(ctx, tenantId, 2026, 10),
  )).toBe(1);
  await expect(t.run((ctx) => ctx.db.get(uploadId))).resolves.toMatchObject({
    status: "done",
    readingsCreated: 1,
    proposals: [expect.objectContaining({ status: "approved" })],
  });
  expect(await t.run((ctx) => ctx.db.query("events").collect())).toHaveLength(1);

  await operator.mutation(api.aiReading.removeUpload, {
    id: uploadId,
    deleteReadings: true,
  });
  expect(await t.run((ctx) => ctx.db.query("readings").collect())).toHaveLength(0);
  expect(await t.run(async (ctx) =>
    await countTenantReadingPeriod(ctx, tenantId, 2026, 10),
  )).toBe(0);
});
