import { describe, expect, it, vi } from "vitest";
import { list } from "../expenses";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, never>) => Promise<Array<Record<string, unknown>>>;
};

function fixture(owner: { tenantId: string; kind: string } | null) {
  const user = { _id: "user-a", role: "office_operator", tenantId: "tenant-a" };
  const tenant = { _id: "tenant-a", archived: false };
  const category = {
    _id: "category-a", tenantId: "tenant-a", name: "Operations", icon: "Tag",
    color: "slate", isTemplate: false, status: "active",
  };
  const expense = {
    _id: "expense-a", tenantId: "tenant-a", categoryId: "category-a", amount: 500,
    currency: "USD", date: "2026-10-10", status: "pending", recordedBy: "user-a",
    attachmentId: "storage-a", createdAt: 10,
  };
  const intent = owner ? {
    _id: "intent-a", tenantId: owner.tenantId, userId: "user-b", kind: owner.kind,
    storageId: "storage-a", createdAt: 1, expiresAt: 100, consumedAt: 2, state: "consumed",
  } : null;
  const get = async (id: string) => [user, tenant, category, expense].find((row) => row._id === id) ?? null;
  const query = (table: string) => {
    let indexedField = "";
    let indexedValue: unknown;
    const cursor = {
      withIndex: (_name: string, select: (q: unknown) => unknown) => {
        const q = { eq: (field: string, value: unknown) => {
          indexedField = field;
          indexedValue = value;
          return q;
        } };
        select(q);
        return cursor;
      },
      order: () => cursor,
      first: async () => table === "uploadIntents" && indexedField === "storageId" && indexedValue === "storage-a"
        ? intent
        : null,
      take: async (count: number) => table === "expenses" && indexedField === "tenantId" && indexedValue === "tenant-a"
        ? [expense].slice(0, count)
        : table === "uploadIntents" && indexedField === "storageId" && indexedValue === "storage-a" && intent
          ? [intent].slice(0, count)
          : [],
    };
    return cursor;
  };
  const getUrl = vi.fn(async () => "private-attachment-url");
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: { get, query },
    storage: { getUrl },
  };
  return { ctx, getUrl };
}

async function invoke(ctx: unknown) {
  return (list as unknown as Handler)._handler(ctx, {});
}

describe("expense attachment access", () => {
  it("returns a file URL only for a consumed expense intent owned by the row tenant", async () => {
    const valid = fixture({ tenantId: "tenant-a", kind: "expenseAttachment" });
    const validRows = await invoke(valid.ctx);
    expect(validRows[0]).toMatchObject({ attachmentPresent: true, attachmentAvailable: true, attachmentUrl: "private-attachment-url" });
    expect(valid.getUrl).toHaveBeenCalledWith("storage-a");

    for (const owner of [
      { tenantId: "tenant-b", kind: "expenseAttachment" },
      { tenantId: "tenant-a", kind: "taskImage" },
      null,
    ]) {
      const invalid = fixture(owner);
      const rows = await invoke(invalid.ctx);
      expect(rows[0]?.attachmentAvailable).toBe(false);
      expect(rows[0]?.attachmentPresent).toBe(true);
      expect(rows[0]?.attachmentUrl).toBeUndefined();
      expect(invalid.getUrl).not.toHaveBeenCalled();
    }
  });
});
