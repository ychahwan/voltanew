import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { consumeUploadIntent, createUploadIntent } from "../storageUploads";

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
