// @vitest-environment edge-runtime
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";
import { modules } from "../test.setup";

async function setup(role: "tenant_admin" | "office_operator" | "field_operator" | "customer" | "platform_admin" = "tenant_admin") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenantA = await ctx.db.insert("tenants", { name: "Tenant A", createdAt: 1 });
    const tenantB = await ctx.db.insert("tenants", { name: "Tenant B", createdAt: 2 });
    const userId = await ctx.db.insert("users", { role, tenantId: tenantA });
    const cabinetA = await ctx.db.insert("cabinets", {
      tenantId: tenantA,
      kind: "electricity",
      name: "Local cabinet",
      code: "CAB-LOCAL",
      location: "Station A",
      status: "operational",
    });
    const cabinetB = await ctx.db.insert("cabinets", {
      tenantId: tenantB,
      kind: "electricity",
      name: "Foreign cabinet",
      code: "CAB-FOREIGN",
      location: "Station B",
      status: "operational",
    });
    return { tenantA, tenantB, userId, cabinetA, cabinetB };
  });
  return { t, ids, asUser: t.withIdentity({ subject: ids.userId }) };
}

async function addUpload(
  t: ReturnType<typeof convexTest>,
  ids: { tenantA: Id<"tenants">; userId: Id<"users"> },
  options: { kind?: "cabinetPhoto" | "meterPhoto"; intentUserId?: Id<"users"> } = {},
) {
  return await t.run(async (ctx) => {
    const now = Date.now();
    const storageId = await ctx.storage.store(new Blob(["image"], { type: "image/jpeg" }));
    const uploadIntentId = await ctx.db.insert("uploadIntents", {
      tenantId: ids.tenantA,
      userId: options.intentUserId ?? ids.userId,
      kind: options.kind ?? "cabinetPhoto",
      storageId,
      createdAt: now - 1_000,
      expiresAt: now + 60_000,
      state: "pending",
    });
    return { storageId, uploadIntentId };
  });
}

describe("cabinet photo mutation authorization", () => {
  it.each(["field_operator", "customer"] as const)(
    "denies %s from setting or clearing cabinet photos",
    async (role) => {
      const { t, ids, asUser } = await setup(role);
      const upload = await addUpload(t, ids);
      await expect(asUser.mutation(api.cabinets.setPhoto, {
        id: ids.cabinetA,
        storageId: upload.storageId,
        uploadIntentId: upload.uploadIntentId,
        mimeType: "image/jpeg",
      })).rejects.toThrow(/Forbidden/);
      await expect(asUser.mutation(api.cabinets.clearPhoto, {
        id: ids.cabinetA,
      })).rejects.toThrow(/Forbidden/);
      const [cabinet, intent] = await t.run(async (ctx) => Promise.all([
        ctx.db.get(ids.cabinetA),
        ctx.db.get(upload.uploadIntentId),
      ]));
      expect(cabinet?.photoStorageId).toBeUndefined();
      expect(intent?.state).toBe("pending");
      expect(intent?.storageId).toBe(upload.storageId);
    },
    30_000,
  );

  it("rejects a foreign cabinet before consuming a same-tenant upload intent", async () => {
    const { t, ids, asUser } = await setup("platform_admin");
    const upload = await addUpload(t, ids);

    await expect(asUser.mutation(api.cabinets.setPhoto, {
      id: ids.cabinetB,
      storageId: upload.storageId,
      uploadIntentId: upload.uploadIntentId,
      mimeType: "image/jpeg",
    })).rejects.toThrow(/wrong tenant/);
    await expect(asUser.mutation(api.cabinets.clearPhoto, {
      id: ids.cabinetB,
    })).rejects.toThrow(/wrong tenant/);
    const intent = await t.run((ctx) => ctx.db.get(upload.uploadIntentId));
    expect(intent?.state).toBe("pending");
    expect(intent?.storageId).toBe(upload.storageId);
  });

  it.each([
    ["another user's intent", { intentUserId: "user-b" as Id<"users"> }],
    ["a meter-photo intent", { kind: "meterPhoto" as const }],
  ])("rejects %s without attaching the uploaded blob", async (_case, options) => {
    const { t, ids, asUser } = await setup();
    const upload = await addUpload(t, ids, options);

    await expect(asUser.mutation(api.cabinets.setPhoto, {
      id: ids.cabinetA,
      storageId: upload.storageId,
      uploadIntentId: upload.uploadIntentId,
      mimeType: "image/jpeg",
    })).rejects.toThrow(/authorization expired or does not match/);
    await expect(t.run(async (ctx) => Promise.all([
      ctx.db.get(ids.cabinetA),
      ctx.db.get(upload.uploadIntentId),
    ]))).resolves.toEqual([
      expect.not.objectContaining({ photoStorageId: upload.storageId }),
      expect.objectContaining({ state: "pending" }),
    ]);
  });

  it("clears only the cabinet reference and retains the stored blob", async () => {
    const { t, ids, asUser } = await setup("office_operator");
    const upload = await addUpload(t, ids);
    await t.run(async (ctx) => {
      await ctx.db.patch(ids.cabinetA, { photoStorageId: upload.storageId });
    });

    await expect(asUser.mutation(api.cabinets.clearPhoto, {
      id: ids.cabinetA,
    })).resolves.toBeNull();
    const [cabinet, storedFile] = await t.run(async (ctx) => Promise.all([
      ctx.db.get(ids.cabinetA),
      ctx.db.system.get("_storage", upload.storageId),
    ]));
    expect(cabinet?.photoStorageId).toBeUndefined();
    expect(storedFile?._id).toBe(upload.storageId);
  });
});
