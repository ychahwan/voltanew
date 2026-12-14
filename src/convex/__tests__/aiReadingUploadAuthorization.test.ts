import { describe, expect, it, vi } from "vitest";
import { createUpload, generateUploadUrl } from "../aiReading";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as unknown as Handler)._handler(ctx, args);

function fixture(options: {
  role?: string;
  cabinetTenant?: string;
} = {}) {
  const now = Date.now();
  const user = {
    _id: "user-a",
    role: options.role ?? "field_operator",
    tenantId: "tenant-a",
  };
  const intent: {
    _id: string;
    tenantId: string;
    userId: string;
    kind: string;
    createdAt: number;
    expiresAt: number;
    state: string;
    storageId?: string;
    ownershipVerifiedAt?: number;
  } = {
    _id: "intent-a",
    tenantId: "tenant-a",
    userId: "user-a",
    kind: "meterPhoto",
    createdAt: now - 1_000,
    expiresAt: now + 60_000,
    state: "pending",
    storageId: "storage-a",
    ownershipVerifiedAt: now - 100,
  };
  const cabinet = {
    _id: "cabinet-a",
    tenantId: options.cabinetTenant ?? "tenant-a",
  };
  const tables: Record<string, Array<Record<string, unknown>>> = {
    users: [user],
    tenants: [{ _id: "tenant-a", archived: false }],
    cabinets: [cabinet],
    uploadIntents: [intent],
    uploads: [],
  };
  const queryCalls: string[] = [];
  const insert = vi.fn(async (table: string, value: Record<string, unknown>) => {
    const id = `${table}-created`;
    tables[table]?.push({ ...value, _id: id });
    return id;
  });
  const patch = vi.fn(async (id: string, values: Record<string, unknown>) => {
    const row = Object.values(tables).flat().find((entry) => entry._id === id);
    if (row) Object.assign(row, values);
  });
  const generateStorageUrl = vi.fn(async () => "https://upload.example/intent");
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    scheduler: { runAfter: async () => undefined },
    db: {
      get: async (id: string) => Object.values(tables).flat().find((row) => row._id === id) ?? null,
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      system: {
        normalizeId: (table: string, id: string) =>
          table === "_storage" && id === "storage-a" ? id : null,
        get: async () => ({
          _id: "storage-a",
          _creationTime: now,
          contentType: "image/jpeg",
          size: 1_024,
        }),
      },
      query: (table: string) => {
        queryCalls.push(table);
        return {
          withIndex: (_index: string, select: (q: unknown) => unknown) => {
            const q = {
              eq: () => q,
              lt: () => q,
            };
            select(q);
            return {
              take: async () => [],
              first: async () => null,
            };
          },
        };
      },
      insert,
      patch,
    },
    storage: { generateUploadUrl },
  };
  return { ctx, tables, queryCalls, insert, patch, generateStorageUrl, intent };
}

describe("AI meter upload authorization and ownership", () => {
  it.each(["collector", "customer", "unknown_role"])(
    "denies %s from generating and attaching meter uploads before storage access",
    async (role) => {
      const { ctx, queryCalls, insert, patch, generateStorageUrl } = fixture({ role });
      const uploadArgs = {
        storageId: "storage-a",
        uploadIntentId: "intent-a",
        mimeType: "image/jpeg",
        cabinetId: "cabinet-a",
        year: 2026,
        month: 10,
      };

      await expect(invoke(generateUploadUrl, ctx, { kind: "meterPhoto" }))
        .rejects.toThrow(/Forbidden/);
      await expect(invoke(createUpload, ctx, uploadArgs))
        .rejects.toThrow(/Forbidden/);

      expect(queryCalls).toEqual([]);
      expect(generateStorageUrl).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
    },
  );

  it("rejects a foreign-tenant cabinet before consuming the upload intent", async () => {
    const { ctx, intent, insert, patch } = fixture({
      cabinetTenant: "tenant-b",
    });

    await expect(invoke(createUpload, ctx, {
      storageId: "storage-a",
      uploadIntentId: "intent-a",
      mimeType: "image/jpeg",
      cabinetId: "cabinet-a",
      year: 2026,
      month: 10,
    })).rejects.toThrow(/Cabinet not found in your tenant/);

    expect(intent.storageId).toBe("storage-a");
    expect(insert).not.toHaveBeenCalled();
    expect(patch).not.toHaveBeenCalled();
  });

  it("consumes a matching intent and attaches a valid same-tenant upload", async () => {
    const { ctx, tables, intent, insert, patch } = fixture();

    await expect(invoke(createUpload, ctx, {
      storageId: "storage-a",
      uploadIntentId: "intent-a",
      mimeType: "image/jpeg",
      cabinetId: "cabinet-a",
      year: 2026,
      month: 10,
    })).resolves.toBe("uploads-created");

    expect(intent).toMatchObject({ storageId: "storage-a", state: "consumed" });
    expect(patch).toHaveBeenCalledOnce();
    expect(insert).toHaveBeenCalledWith("uploads", expect.objectContaining({
      tenantId: "tenant-a",
      cabinetId: "cabinet-a",
      storageId: "storage-a",
      uploadedBy: "user-a",
      status: "pending",
    }));
    expect(tables.uploads).toHaveLength(1);
  });
});
