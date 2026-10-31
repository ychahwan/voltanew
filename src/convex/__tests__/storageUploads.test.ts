import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
  consumeUploadIntent,
  createUploadIntent,
  readBoundedUploadBody,
  sniffUploadContentType,
  uploadFile,
} from "../storageUploads";
import { convexTest } from "convex-test";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

const now = 1_800_000_000_000;
const intentId = "intent-1" as Id<"uploadIntents">;
const storageId = "storage-1" as Id<"_storage">;

type HttpHandler = {
  _handler: (ctx: unknown, request: Request) => Promise<Response>;
};

function uploadHttpContext(options: {
  userId?: string;
  bindError?: Error;
} = {}) {
  const mutationCalls: Array<Record<string, unknown>> = [];
  const stored: Blob[] = [];
  const deleted: string[] = [];
  const ctx = {
    auth: {
      getUserIdentity: async () => options.userId
        ? { subject: options.userId }
        : null,
    },
    runQuery: async (_reference: unknown, args: Record<string, unknown>) =>
      "userId" in args
        ? { intentId: "intent-a", tenantId: "tenant-a", kind: "meterPhoto" }
        : "intent-a",
    runMutation: async (_reference: unknown, args: Record<string, unknown>) => {
      mutationCalls.push(args);
      if (options.bindError) throw options.bindError;
      return null;
    },
    storage: {
      store: async (blob: Blob) => {
        stored.push(blob);
        return storageId;
      },
      delete: async (id: string) => { deleted.push(id); },
    },
  };
  return { ctx, mutationCalls, stored, deleted };
}

function uploadRequest(body: Uint8Array, contentType = "image/jpeg") {
  return new Request("https://example.convex.site/storage-upload?intentId=intent-a", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: new Uint8Array(body),
  });
}

const invokeUpload = (ctx: unknown, request: Request) =>
  (uploadFile as unknown as HttpHandler)._handler(ctx, request);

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
        ownershipVerifiedAt: now - 100,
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

  it("rejects a legacy intent with a storage ID but no server ownership proof", async () => {
    const { ctx, patched } = fixture({ intent: {
      _id: intentId,
      tenantId: "tenant-a",
      userId: "user-a",
      kind: "meterPhoto",
      createdAt: now - 1_000,
      expiresAt: now + 60_000,
      state: "pending",
      // Older native-upload flows could write a storage ID without proving
      // that it came from this user's authenticated upload request.
      storageId,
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

  it("refuses the legacy verifier that accepted caller-selected storage IDs", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const ownerId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const intentId = await ctx.db.insert("uploadIntents", {
        tenantId, userId: ownerId, kind: "meterPhoto", createdAt: createdAt - 1_000,
        expiresAt: createdAt + 60_000, state: "pending",
      });
      const unrelatedStorageId = await ctx.storage.store(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/jpeg" }),
      );
      return { ownerId, intentId, unrelatedStorageId };
    });

    await expect(t.withIdentity({ subject: ids.ownerId }).action(api.storageUploads.verifyContent, {
      intentId: ids.intentId,
      storageId: ids.unrelatedStorageId,
    })).rejects.toThrow(/authenticated file uploads/);
    await t.run(async (ctx) => {
      expect((await ctx.db.get(ids.intentId))?.storageId).toBeUndefined();
    });
  });

  it("binds a server-created file only to the same user's active tenant intent", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const otherTenantId = await ctx.db.insert("tenants", { name: "Other tenant", createdAt });
      const userId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const otherUserId = await ctx.db.insert("users", { tenantId: otherTenantId, role: "field_operator" });
      const intentId = await ctx.db.insert("uploadIntents", {
        tenantId, userId, kind: "meterPhoto", createdAt: createdAt - 1_000,
        expiresAt: createdAt + 60_000, state: "pending",
      });
      const fileId = await ctx.storage.store(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: "image/jpeg" }),
      );
      return { tenantId, otherTenantId, userId, otherUserId, intentId, fileId };
    });

    await expect(t.mutation(internal.storageUploads.bindAuthenticatedUpload, {
      intentId: ids.intentId,
      storageId: ids.fileId,
      userId: ids.otherUserId,
      tenantId: ids.otherTenantId,
      contentType: "image/jpeg",
      size: 4,
    })).rejects.toThrow(/does not match this account/);
    await t.mutation(internal.storageUploads.bindAuthenticatedUpload, {
      intentId: ids.intentId,
      storageId: ids.fileId,
      userId: ids.userId,
      tenantId: ids.tenantId,
      contentType: "image/jpeg",
      size: 4,
    });
    await t.run(async (ctx) => {
      expect(await ctx.db.get(ids.intentId)).toMatchObject({
        storageId: ids.fileId,
        ownershipVerifiedAt: expect.any(Number),
      });
    });
  });

  it("rechecks purpose-specific permissions and task ownership before upload", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const createdAt = Date.now();
      const tenantId = await ctx.db.insert("tenants", { name: "Upload tenant", createdAt });
      const fieldUserId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const otherFieldUserId = await ctx.db.insert("users", { tenantId, role: "field_operator" });
      const expenseIntentId = await ctx.db.insert("uploadIntents", {
        tenantId,
        userId: fieldUserId,
        kind: "expenseAttachment",
        createdAt,
        expiresAt: createdAt + 60_000,
        state: "pending",
      });
      const taskId = await ctx.db.insert("tasks", {
        tenantId,
        title: "Repair",
        status: "todo",
        priority: "medium",
        assigneeId: fieldUserId,
        creatorId: otherFieldUserId,
        createdAt,
      });
      const taskIntentId = await ctx.db.insert("uploadIntents", {
        tenantId,
        userId: fieldUserId,
        kind: "taskImage",
        taskId,
        createdAt,
        expiresAt: createdAt + 60_000,
        state: "pending",
      });
      return { fieldUserId, otherFieldUserId, expenseIntentId, taskId, taskIntentId };
    });

    await expect(t.query(internal.storageUploads.verificationTarget, {
      intentId: ids.expenseIntentId,
      userId: ids.fieldUserId,
    })).rejects.toThrow(/Forbidden/);
    await expect(t.query(internal.storageUploads.verificationTarget, {
      intentId: ids.taskIntentId,
      userId: ids.otherFieldUserId,
    })).rejects.toThrow(/does not match this account/);
    await expect(t.query(internal.storageUploads.verificationTarget, {
      intentId: ids.taskIntentId,
      userId: ids.fieldUserId,
    })).resolves.toMatchObject({ kind: "taskImage" });

    await t.run(async (ctx) => {
      await ctx.db.patch(ids.taskId, { status: "done" });
    });
    await expect(t.query(internal.storageUploads.verificationTarget, {
      intentId: ids.taskIntentId,
      userId: ids.fieldUserId,
    })).rejects.toThrow(/no longer accepts an image/);
  });

  it("rejects an upload body that exceeds its limit even without Content-Length", async () => {
    const request = new Request("https://example.test/storage-upload", {
      method: "POST",
      body: new Uint8Array([1, 2, 3, 4]),
    });
    expect(request.headers.get("Content-Length")).toBeNull();
    await expect(readBoundedUploadBody(request, 3)).rejects.toThrow(/size limit/);
  });

  it("reads a request body within its byte limit", async () => {
    const request = new Request("https://example.test/storage-upload", {
      method: "POST",
      body: new Uint8Array([1, 2, 3]),
    });
    await expect(readBoundedUploadBody(request, 3)).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it("stores and binds only bytes from the authenticated request", async () => {
    const { ctx, mutationCalls, stored, deleted } = uploadHttpContext({ userId: "user-a" });
    const response = await invokeUpload(
      ctx,
      uploadRequest(new Uint8Array([0xff, 0xd8, 0xff, 0x01])),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ storageId });
    expect(stored).toHaveLength(1);
    expect(stored[0].type).toBe("image/jpeg");
    expect(mutationCalls).toEqual([{
      intentId: "intent-a",
      storageId,
      userId: "user-a",
      tenantId: "tenant-a",
      contentType: "image/jpeg",
      size: 4,
    }]);
    expect(deleted).toEqual([]);
  });

  it("rejects unauthenticated and signature-mismatched requests before storage", async () => {
    const anonymous = uploadHttpContext();
    const unauthorized = await invokeUpload(
      anonymous.ctx,
      uploadRequest(new Uint8Array([0xff, 0xd8, 0xff])),
    );
    expect(unauthorized.status).toBe(401);
    expect(anonymous.stored).toHaveLength(0);

    const caller = uploadHttpContext({ userId: "user-a" });
    const invalid = await invokeUpload(
      caller.ctx,
      uploadRequest(new TextEncoder().encode("not an image")),
    );
    expect(invalid.status).toBe(415);
    expect(caller.stored).toHaveLength(0);
    expect(caller.mutationCalls).toHaveLength(0);
  });

  it("returns a bounded-size error before storing an oversized upload", async () => {
    const { ctx, stored } = uploadHttpContext({ userId: "user-a" });
    const request = new Request(
      "https://example.convex.site/storage-upload?intentId=intent-a",
      {
        method: "POST",
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Length": String(15 * 1024 * 1024 + 1),
        },
        body: new Uint8Array([0xff, 0xd8, 0xff]),
      },
    );
    const response = await invokeUpload(ctx, request);
    expect(response.status).toBe(413);
    expect(stored).toHaveLength(0);
  });

  it("deletes a server-created blob when binding the intent fails", async () => {
    const { ctx, stored, deleted } = uploadHttpContext({
      userId: "user-a",
      bindError: new Error("Upload authorization expired"),
    });
    const response = await invokeUpload(
      ctx,
      uploadRequest(new Uint8Array([0xff, 0xd8, 0xff])),
    );

    expect(response.status).toBe(400);
    expect(stored).toHaveLength(1);
    expect(deleted).toEqual([storageId]);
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
    };
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await expect(createUploadIntent(ctx as never, {
        tenantId: "tenant-a" as Id<"tenants">,
        userId: "user-a" as Id<"users">,
        kind: "expenseAttachment",
      })).resolves.toEqual({ intentId: "intent-new" });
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
