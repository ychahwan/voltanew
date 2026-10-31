// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

it("enforces AI proposal reviewer role and tenant scope through public mutations", async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Review A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Review B", createdAt: 2 });
    const adminA = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantA });
    const fieldA = await ctx.db.insert("users", { role: "field_operator", tenantId: tenantA });
    const collectorA = await ctx.db.insert("users", { role: "collector", tenantId: tenantA });
    const customerA = await ctx.db.insert("users", { role: "customer", tenantId: tenantA });
    const adminB = await ctx.db.insert("users", { role: "tenant_admin", tenantId: tenantB });

    const cabinetA = await ctx.db.insert("cabinets", {
      tenantId: tenantA,
      kind: "electricity",
      name: "Review cabinet A",
      code: "EL-REVIEW-A",
      location: "Test",
      status: "operational",
    });
    const cabinetB = await ctx.db.insert("cabinets", {
      tenantId: tenantB,
      kind: "electricity",
      name: "Review cabinet B",
      code: "EL-REVIEW-B",
      location: "Test",
      status: "operational",
    });
    const clientA = await ctx.db.insert("clients", {
      tenantId: tenantA,
      name: "Review client A",
      address: "Test",
      code: "CL-REVIEW-A",
      status: "active",
      balanceDue: 0,
      createdAt: 1,
    });
    const clientB = await ctx.db.insert("clients", {
      tenantId: tenantB,
      name: "Review client B",
      address: "Test",
      code: "CL-REVIEW-B",
      status: "active",
      balanceDue: 0,
      createdAt: 2,
    });
    const switchA = await ctx.db.insert("switches", {
      tenantId: tenantA,
      cabinetId: cabinetA,
      clientId: clientA,
      code: "SW-REVIEW-A",
      cableCode: "CB-REVIEW-A",
      type: "10A",
      billingMode: "consumption",
      status: "active",
    });
    const switchB = await ctx.db.insert("switches", {
      tenantId: tenantB,
      cabinetId: cabinetB,
      clientId: clientB,
      code: "SW-REVIEW-B",
      cableCode: "CB-REVIEW-B",
      type: "10A",
      billingMode: "consumption",
      status: "active",
    });
    const storageA = await ctx.storage.store(new Blob(["photo A"], { type: "image/jpeg" }));
    const storageB = await ctx.storage.store(new Blob(["photo B"], { type: "image/jpeg" }));
    const proposal = {
      switchId: switchA,
      switchCode: "SW-REVIEW-A",
      meterValue: 125,
      confidence: 0.95,
      status: "pending" as const,
    };
    const uploadA = await ctx.db.insert("uploads", {
      tenantId: tenantA,
      cabinetId: cabinetA,
      year: 2026,
      month: 10,
      storageId: storageA,
      mimeType: "image/jpeg",
      status: "review",
      uploadedBy: fieldA,
      readingsCreated: 0,
      proposals: [proposal],
      createdAt: 1,
    });
    const uploadB = await ctx.db.insert("uploads", {
      tenantId: tenantB,
      cabinetId: cabinetB,
      year: 2026,
      month: 10,
      storageId: storageB,
      mimeType: "image/jpeg",
      status: "review",
      uploadedBy: adminB,
      readingsCreated: 0,
      proposals: [{ ...proposal, switchId: switchB, switchCode: "SW-REVIEW-B" }],
      createdAt: 2,
    });

    return { adminA, fieldA, collectorA, customerA, tenantA, tenantB, uploadA, uploadB, switchA, switchB };
  });

  await expect(t.mutation(api.aiReading.approveAiProposal, {
    uploadId: ids.uploadA,
    switchId: ids.switchA,
  })).rejects.toThrow(/Not authenticated/);
  await expect(t.mutation(api.aiReading.rejectAiProposal, {
    uploadId: ids.uploadA,
    switchId: ids.switchA,
  })).rejects.toThrow(/Not authenticated/);

  for (const userId of [ids.collectorA, ids.customerA]) {
    const caller = t.withIdentity({ subject: userId });
    await expect(caller.mutation(api.aiReading.approveAiProposal, {
      uploadId: ids.uploadA,
      switchId: ids.switchA,
    })).rejects.toThrow(/Forbidden/);
    await expect(caller.mutation(api.aiReading.rejectAiProposal, {
      uploadId: ids.uploadA,
      switchId: ids.switchA,
    })).rejects.toThrow(/Forbidden/);
  }

  const tenantAdminA = t.withIdentity({ subject: ids.adminA });
  await expect(tenantAdminA.mutation(api.aiReading.approveAiProposal, {
    uploadId: ids.uploadB,
    switchId: ids.switchB,
  })).rejects.toThrow("Review item not found");
  await expect(tenantAdminA.mutation(api.aiReading.rejectAiProposal, {
    uploadId: ids.uploadB,
    switchId: ids.switchB,
  })).rejects.toThrow("Review item not found");

  await t.run(async (ctx) => {
    expect(await ctx.db.query("readings").collect()).toHaveLength(0);
    expect(await ctx.db.query("events").collect()).toHaveLength(0);
    expect(await ctx.db.get(ids.uploadA)).toMatchObject({
      tenantId: ids.tenantA,
      status: "review",
      proposals: [{ status: "pending" }],
    });
    expect(await ctx.db.get(ids.uploadB)).toMatchObject({
      tenantId: ids.tenantB,
      status: "review",
      proposals: [{ status: "pending" }],
    });
  });

  await t.withIdentity({ subject: ids.fieldA }).mutation(api.aiReading.rejectAiProposal, {
    uploadId: ids.uploadA,
    switchId: ids.switchA,
  });
  await t.run(async (ctx) => {
    expect(await ctx.db.query("readings").collect()).toHaveLength(0);
    expect(await ctx.db.get(ids.uploadA)).toMatchObject({
      status: "done",
      proposals: [{ status: "rejected", reviewedBy: ids.fieldA }],
    });
    expect(await ctx.db.query("events").collect()).toMatchObject([
      { type: "reading.ai_rejected", actorId: ids.fieldA },
    ]);
  });
});
