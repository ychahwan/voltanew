import { describe, expect, it } from "vitest";
import type { Id } from "../_generated/dataModel";
import { consumeUploadIntent } from "../storageUploads";

const now = 1_800_000_000_000;
const intentId = "intent-1" as Id<"uploadIntents">;
const storageId = "storage-1" as Id<"_storage">;

function fixture(overrides: {
  intent?: Record<string, unknown> | null;
  file?: Record<string, unknown> | null;
  priorClaim?: Record<string, unknown> | null;
} = {}) {
  const intent = overrides.intent === undefined
    ? {
        _id: intentId,
        tenantId: "tenant-a",
        userId: "user-a",
        kind: "meterPhoto",
        createdAt: now - 1_000,
        expiresAt: now + 60_000,
      }
    : overrides.intent;
  const file = overrides.file === undefined
    ? { _id: storageId, _creationTime: now, contentType: "image/jpeg", size: 1024 }
    : overrides.file;
  const queries: string[] = [];
  const ctx = {
    db: {
      get: async () => intent,
      system: { get: async () => file },
      query: (table: string) => ({
        withIndex: (index: string) => {
          queries.push(`${table}.${index}`);
          return { first: async () => overrides.priorClaim ?? null };
        },
      }),
      patch: async () => undefined,
    },
  };
  return { ctx, queries };
}

describe("storage upload ownership intents", () => {
  it("allows a matching, recent, correctly typed upload once", async () => {
    const { ctx, queries } = fixture();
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
    expect(queries).toEqual(["uploadIntents.by_storage"]);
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
});
