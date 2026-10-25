// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { expect, it } from "vitest";
import { internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

async function fixture() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantId = await ctx.db.insert("tenants", {
      name: "AI lease tenant",
      createdAt: 1,
    });
    const uploaderId = await ctx.db.insert("users", {
      role: "office_operator",
      tenantId,
    });
    const cabinetId = await ctx.db.insert("cabinets", {
      tenantId,
      kind: "electricity",
      name: "Lease cabinet",
      code: "EL-LEASE",
      location: "Test",
      status: "operational",
    });
    const storageId = await ctx.storage.store(new Blob(["meter photo"], { type: "image/jpeg" }));
    const uploadId = await ctx.db.insert("uploads", {
      tenantId,
      cabinetId,
      year: 2026,
      month: 10,
      storageId,
      mimeType: "image/jpeg",
      status: "processing",
      uploadedBy: uploaderId,
      createdAt: 1,
      processedAt: 1,
      processingAttempts: 1,
    });
    return { tenantId, uploadId };
  });
  return { t, ...ids };
}

it("recovers an expired AI upload lease once and persists the retry count", async () => {
  const { t, tenantId, uploadId } = await fixture();

  await expect(t.query(internal.aiReading.nextPendingUpload, { tenantId })).resolves.toBe(uploadId);
  await expect(t.mutation(internal.aiReading.claimUpload, { uploadId })).resolves.toBe(true);
  await expect(t.mutation(internal.aiReading.claimUpload, { uploadId })).resolves.toBe(false);
  await expect(t.run((ctx) => ctx.db.get(uploadId))).resolves.toMatchObject({
    status: "processing",
    processingAttempts: 2,
  });
});

it("moves an upload to failed after the bounded crash-retry limit", async () => {
  const { t, tenantId, uploadId } = await fixture();
  await t.run(async (ctx) => {
    await ctx.db.patch(uploadId, { processingAttempts: 3 });
  });

  await expect(t.query(internal.aiReading.nextPendingUpload, { tenantId })).resolves.toBe(uploadId);
  await expect(t.mutation(internal.aiReading.claimUpload, { uploadId })).resolves.toBe(false);
  await expect(t.run((ctx) => ctx.db.get(uploadId))).resolves.toMatchObject({
    status: "failed",
    processingAttempts: 3,
    error: "Worker stopped unexpectedly 3 times; retry limit reached",
  });
});

it("does not recover active leases or process uploads for archived tenants", async () => {
  const { t, tenantId, uploadId } = await fixture();
  const now = Date.now();
  await t.run(async (ctx) => {
    await ctx.db.patch(uploadId, { processedAt: now });
  });
  await expect(t.query(internal.aiReading.nextPendingUpload, { tenantId })).resolves.toBeNull();
  await expect(t.mutation(internal.aiReading.claimUpload, { uploadId })).resolves.toBe(false);

  await t.run(async (ctx) => {
    await ctx.db.patch(tenantId, { archived: true });
    await ctx.db.patch(uploadId, { processedAt: 1 });
  });
  await expect(t.query(internal.aiReading.nextPendingUpload, { tenantId })).resolves.toBeNull();
  await expect(t.mutation(internal.aiReading.claimUpload, { uploadId })).resolves.toBe(false);
});
