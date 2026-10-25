import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { consumeUploadIntent, createUploadIntent, sniffUploadContentType } from "../storageUploads";
import { convexTest } from "convex-test";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

const now = 1_800_000_000_000;
const intentId = "intent-1" as Id<"uploadIntents">;
const storageId = "storage-1" as Id<"_storage">;

function fixture(overrides: {
  intent?: Record<string, unknown> | null;
  file?: Record<string, unknown> | null;
  priorClaim?: Record<string, unknown> | null;
  referencedBy?: string[];
} = {}) {
  const intent = overrides.intent === undefined
    ? {
        _id: intentId,
        tenantId: "tenant-a",
        userId: "user-a",
        kind: "meterPhoto",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
        state: "pending",
        storageId,
      }
    : overrides.intent;
  const file = overrides.file === undefined
    ? { _id: storageId, _creationTime: now, contentType: "image/jpeg", size: 1024 }
    : overrides.file;
  const queries: string[] = [];
  const patched: Array<{ id: string; value: Record<string, unknown> }> = [];
  const ctx = {
    db: {
      get: async () => intent,
      system: { get: async () => file },
      query: (table: string) => ({
        withIndex: (index: string) => {
          queries.push(`${table}.${index}`);
          return {
            first: async () => table === "uploadIntents"
              ? overrides.priorClaim ?? null
              : overrides.referencedBy?.includes(table)
                ? { _id: `legacy-${table}` }
                : null,
          };
        },
      }),
      patch: async (id: string, value: Record<string, unknown>) => { patched.push({ id, value }); },
    },
  };
  return { ctx, queries, patched };
}

describe("storage upload ownership intents", () => {
  it.each([
    ["jpeg", [0xff, 0xd8, 0xff], "image/jpeg"],
    ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/png"],
    ["webp", [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50], "image/webp"],
    ["pdf", [0x25, 0x50, 0x44, 0x46, 0x2d], "application/pdf"],
  ])("identifies %s from its file signature", (_name, data, expected) => {
    expect(sniffUploadContentType(new Uint8Array(data))).toBe(expected);
  });

  it("rejects unknown file signatures", () => {
    expect(sniffUploadContentType(new TextEncoder().encode("not really an image"))).toBeNull();
  });

  it("requires the intent to be bound by content verification before attachment", async () => {
    const { ctx, patched } = fixture({ intent: {
      _id: intentId,
      tenantId: "tenant-a",
      userId: "user-a",
      kind: "meterPhoto",
      createdAt: now - 1_000,
      expiresAt: now + 60_000,
      state: "pending",
    } });
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(consumeUploadIntent(ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
      })).rejects.toThrow(/content verification is required/);
      expect(patched).toHaveLength(0);
    } finally {
      Date.now = originalNow;
    }
  });

  it("binds valid object bytes to the authenticated user's upload intent", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const userId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const intentId = await ctx.db.insert("uploadIntents", {
        tenantId, userId, kind: "meterPhoto", createdAt: createdAt - 1_000, expiresAt: createdAt + 60_000, state: "pending",
      });
      const uploadedStorageId = await ctx.storage.store(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/jpeg" }),
      );
      const metadata = await ctx.db.system.get("_storage", uploadedStorageId);
      return { tenantId, userId, intentId, uploadedStorageId, metadata };
    });
    expect(ids.metadata).toMatchObject({ size: 4 });
    const caller = t.withIdentity({ subject: ids.userId });

    await expect(caller.action(api.storageUploads.verifyContent, {
      intentId: ids.intentId,
      storageId: ids.uploadedStorageId,
    })).resolves.toEqual({ verified: true });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(ids.intentId)).toMatchObject({
        userId: ids.userId,
        tenantId: ids.tenantId,
        storageId: ids.uploadedStorageId,
        state: "pending",
      });
    });
  });

  it("rejects bytes whose signature disagrees with the claimed MIME type", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const userId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const intentId = await ctx.db.insert("uploadIntents", {
        tenantId, userId, kind: "meterPhoto", createdAt: createdAt - 1_000, expiresAt: createdAt + 60_000, state: "pending",
      });
      const uploadedStorageId = await ctx.storage.store(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/png" }),
      );
      return { userId, intentId, uploadedStorageId };
    });

    await expect(t.withIdentity({ subject: ids.userId }).action(api.storageUploads.verifyContent, {
      intentId: ids.intentId,
      storageId: ids.uploadedStorageId,
    })).rejects.toThrow(/do not match/);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.intentId))?.storageId).toBeUndefined();
    });
  });

  it("does not let another authenticated user verify an intent", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const ownerId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const otherId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const intentId = await ctx.db.insert("uploadIntents", {
        tenantId, userId: ownerId, kind: "meterPhoto", createdAt: createdAt - 1_000,
        expiresAt: createdAt + 60_000, state: "pending",
      });
      const uploadedStorageId = await ctx.storage.store(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/jpeg" }),
      );
      return { ownerId, otherId, intentId, uploadedStorageId };
    });

    await expect(t.withIdentity({ subject: ids.otherId }).action(api.storageUploads.verifyContent, {
      intentId: ids.intentId,
      storageId: ids.uploadedStorageId,
    })).rejects.toThrow(/does not match this account/);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.intentId))?.storageId).toBeUndefined();
    });
  });

  it("expires only pending intents and marks new intents as pending", async () => {
    const expiredPending = { _id: "expired-pending", state: "pending" };
    const deleted: string[] = [];
    const inserted: Record<string, unknown>[] = [];
    const indexCalls: Array<{ name: string; filters: Array<[string, unknown]> }> = [];
    const ctx = {
      db: {
        query: (table: string) => ({
          withIndex: (name: string, build: (q: unknown) => unknown) => {
            const filters: Array<[string, unknown]> = [];
            const q = {
              eq: (field: string, value: unknown) => { filters.push([field, value]); return q; },
              lt: (field: string, value: unknown) => { filters.push([field, value]); return q; },
            };
            build(q);
            indexCalls.push({ name: `${table}.${name}`, filters });
            return { take: async () => [expiredPending] };
          },
        }),
        delete: async (id: string) => { deleted.push(id); },
        insert: async (_table: string, value: Record<string, unknown>) => {
          inserted.push(value);
          return "intent-new";
        },
      },
      storage: { generateUploadUrl: async () => "upload-url" },
    };
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(createUploadIntent(ctx as never, {
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "expenseAttachment",
      })).resolves.toEqual({ uploadUrl: "upload-url", intentId: "intent-new" });
    } finally {
      Date.now = originalNow;
    }
    expect(indexCalls).toEqual([{
      name: "uploadIntents.by_state_expires_at",
      filters: [["state", "pending"], ["expiresAt", now]],
    }]);
    expect(deleted).toEqual(["expired-pending"]);
    expect(inserted[0]).toMatchObject({ tenantId: "tenant-a", userId: "user-a", state: "pending" });
  });

  it("allows a matching, recent, correctly typed upload once", async () => {
    const { ctx, queries, patched } = fixture();
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(consumeUploadIntent(ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
        mimeType: "image/jpeg",
      })).resolves.toBeUndefined();
    } finally {
      Date.now = originalNow;
    }
    expect(queries).toEqual([
      "cabinets.by_storage",
      "uploads.by_storage",
      "tasks.by_storage",
      "taskCompletionPhotos.by_storage",
      "expenses.by_storage",
      "uploadIntents.by_storage",
    ]);
    expect(patched).toEqual([{
      id: intentId,
      value: { storageId, consumedAt: now, state: "consumed" },
    }]);
  });

  it.each([
    ["foreign tenant", { tenantId: "tenant-b" }],
    ["foreign user", { userId: "user-b" }],
    ["different purpose", { kind: "taskImage" }],
    ["already consumed", { consumedAt: now - 1 }],
    ["expired", { expiresAt: now - 1 }],
  ])("rejects %s", async (_name, change) => {
    const { ctx } = fixture({ intent: {
      _id: intentId,
      tenantId: "tenant-a",
      userId: "user-a",
      kind: "meterPhoto",
      createdAt: now - 1_000,
      expiresAt: now + 60_000,
      ...change,
    } });
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(consumeUploadIntent(ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
      })).rejects.toThrow(/authorization expired or does not match/);
    } finally {
      Date.now = originalNow;
    }
  });

  it("rejects objects created outside the intent window", async () => {
    const { ctx } = fixture({ file: {
      _id: storageId,
      _creationTime: now - 2_000,
      contentType: "image/jpeg",
      size: 1024,
    } });
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(consumeUploadIntent(ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
      })).rejects.toThrow(/authorized upload window/);
    } finally {
      Date.now = originalNow;
    }
  });

  it("rejects invalid content and storage IDs already claimed by another intent", async () => {
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      const invalid = fixture({ file: {
        _id: storageId,
        _creationTime: now,
        contentType: "application/pdf",
        size: 1024,
      } });
      await expect(consumeUploadIntent(invalid.ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
      })).rejects.toThrow(/Only JPEG/);

      const claimed = fixture({ priorClaim: { _id: "prior-intent" } });
      await expect(consumeUploadIntent(claimed.ctx as never, {
        intentId,
        storageId,
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "meterPhoto",
      })).rejects.toThrow(/already been attached/);
    } finally {
      Date.now = originalNow;
    }
  });

  it.each(["cabinets", "uploads", "tasks", "taskCompletionPhotos", "expenses"])(
    "rejects a legacy storage object already referenced by %s before consuming the new intent",
    async (table) => {
      const { ctx, patched } = fixture({ referencedBy: [table] });
      const originalNow = Date.now;
      Date.now = () => now;
      try {
        await expect(consumeUploadIntent(ctx as never, {
          intentId,
          storageId,
          tenantId: "tenant-a" as Id<"tenants">,
          userId: "user-a" as Id<"users">,
          kind: "meterPhoto",
        })).rejects.toThrow(/already attached to a record/);
      } finally {
        Date.now = originalNow;
      }
      expect(patched).toEqual([]);
    },
  );
});
