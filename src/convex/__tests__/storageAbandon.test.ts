import { describe, expect, it, vi } from "vitest";
import { abandon } from "../storageUploads";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const invoke = (ctx: unknown, args: Record<string, unknown>) =>
  (abandon as unknown as Handler)._handler(ctx, args);

function fixture(options: {
  ownerId?: string;
  consumed?: boolean;
  ownershipVerified?: boolean;
} = {}) {
  const intent = {
    _id: "intent-a",
    userId: options.ownerId ?? "user-a",
    tenantId: "tenant-a",
    kind: "expenseAttachment",
    storageId: options.ownershipVerified ? "storage-a" : undefined,
    ownershipVerifiedAt: options.ownershipVerified ? Date.now() - 500 : undefined,
    state: options.consumed ? "consumed" : "pending",
    createdAt: Date.now() - 1_000,
    expiresAt: Date.now() + 60_000,
    consumedAt: options.consumed ? Date.now() - 100 : undefined,
  };
  const deletedRows: string[] = [];
  const deleteBlob = vi.fn(async () => undefined);
  const getStorageMetadata = vi.fn(async () => {
    throw new Error("Blob metadata must not be used as ownership proof");
  });
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get: async (id: string) =>
        id === "user-a"
          ? { _id: "user-a", tenantId: "tenant-a", role: "office_operator" }
          : id === "intent-a"
            ? intent
            : null,
      system: {
        normalizeId: (table: string, id: string) =>
          table === "_storage" && id.startsWith("storage-") ? id : null,
        get: getStorageMetadata,
      },
      delete: async (id: string) => {
        deletedRows.push(id);
      },
      query: (table: string) => ({
        withIndex: (index: string) => ({
          first: async () => null,
          take: async () => table === "uploadIntents" && index === "by_storage"
            ? [intent]
            : [],
        }),
      }),
    },
    storage: { delete: deleteBlob },
  };
  return { ctx, deletedRows, deleteBlob, getStorageMetadata };
}

describe("abandoning unattached uploads", () => {
  it("revokes the caller's pending intent without deleting an unbound blob", async () => {
    const { ctx, deletedRows, deleteBlob, getStorageMetadata } = fixture();

    await expect(
      invoke(ctx, { intentId: "intent-a", storageId: "storage-a" }),
    ).resolves.toEqual({ deleted: false, intentRevoked: true });

    expect(deletedRows).toEqual(["intent-a"]);
    expect(deleteBlob).not.toHaveBeenCalled();
    expect(getStorageMetadata).not.toHaveBeenCalled();
  });

  it("cannot delete a different user's recent unclaimed storage object", async () => {
    const { ctx, deletedRows, deleteBlob } = fixture();

    // Convex does not expose which generated upload URL created this storage
    // ID. Even if the caller supplies a valid recent foreign ID, only their
    // own pending intent may be revoked.
    await expect(
      invoke(ctx, { intentId: "intent-a", storageId: "storage-foreign" }),
    ).resolves.toEqual({ deleted: false, intentRevoked: true });

    expect(deletedRows).toEqual(["intent-a"]);
    expect(deleteBlob).not.toHaveBeenCalled();
  });

  it("does not let another user revoke the upload intent", async () => {
    const { ctx, deletedRows, deleteBlob } = fixture({ ownerId: "user-b" });

    await expect(
      invoke(ctx, { intentId: "intent-a", storageId: "storage-a" }),
    ).rejects.toThrow(/Upload intent not found/);

    expect(deletedRows).toEqual([]);
    expect(deleteBlob).not.toHaveBeenCalled();
  });

  it("deletes an unreferenced blob only when the server bound its ownership", async () => {
    const { ctx, deletedRows, deleteBlob } = fixture({ ownershipVerified: true });

    await expect(invoke(ctx, { intentId: "intent-a" })).resolves.toEqual({
      deleted: true,
      intentRevoked: true,
    });

    expect(deleteBlob).toHaveBeenCalledWith("storage-a");
    expect(deletedRows).toEqual(["intent-a"]);
  });

  it("does not revoke an already attached upload", async () => {
    const { ctx, deletedRows, deleteBlob } = fixture({ consumed: true });

    await expect(
      invoke(ctx, { intentId: "intent-a", storageId: "storage-a" }),
    ).rejects.toThrow(/Attached uploads cannot be abandoned/);

    expect(deletedRows).toEqual([]);
    expect(deleteBlob).not.toHaveBeenCalled();
  });

  it("rejects malformed storage IDs before revoking the intent", async () => {
    const { ctx, deletedRows, deleteBlob } = fixture();

    await expect(
      invoke(ctx, { intentId: "intent-a", storageId: "not-a-storage-id" }),
    ).rejects.toThrow(/Invalid upload file reference/);

    expect(deletedRows).toEqual([]);
    expect(deleteBlob).not.toHaveBeenCalled();
  });
});
