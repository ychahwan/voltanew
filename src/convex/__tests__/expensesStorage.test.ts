import { describe, expect, it, vi } from "vitest";
import { remove, update } from "../expenses";

type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

const now = 1_800_000_000_000;

function fixture(withForeignReference = false) {
  const tables: Record<string, Record<string, unknown>[]> = {
    users: [{ _id: "user-a", role: "office_operator", tenantId: "tenant-a" }],
    tenants: [{ _id: "tenant-a", archived: false }],
    expenses: [{
      _id: "expense-a",
      tenantId: "tenant-a",
      categoryId: "category-a",
      amount: 500,
      currency: "USD",
      date: "2026-10-10",
      recordedBy: "user-a",
      attachmentId: "storage-old",
      createdAt: now - 10_000,
    }],
    expenseCategories: [{
      _id: "category-a",
      tenantId: "tenant-a",
      name: "Operations",
      icon: "Tag",
      color: "slate",
      isTemplate: false,
      status: "active",
    }],
    cabinets: withForeignReference
      ? [{ _id: "cabinet-b", tenantId: "tenant-b", photoStorageId: "storage-old" }]
      : [],
    uploads: [],
    tasks: [],
    uploadIntents: [{
      _id: "intent-a",
      tenantId: "tenant-a",
      userId: "user-a",
      kind: "expenseAttachment",
      storageId: "storage-new",
      ownershipVerifiedAt: now - 500,
      createdAt: now - 1_000,
      expiresAt: now + 60_000,
    }],
    events: [],
  };
  const deletedStorage = vi.fn(async () => undefined);
  const get = vi.fn(async (idOrTable: string, id?: string) =>
    Object.values(tables).flat().find((row) => row._id === (id ?? idOrTable)) ?? null,
  );
  const cursorFor = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    const cursor = {
      withIndex: (_index: string, select: (q: unknown) => unknown) => {
        const q = {
          eq: (field: string, value: unknown) => {
            rows = rows.filter((row) => row[field] === value);
            return q;
          },
          lt: (field: string, value: number) => {
            rows = rows.filter((row) => Number(row[field]) < value);
            return q;
          },
        };
        select(q);
        return cursor;
      },
      first: async () => rows[0] ?? null,
      take: async (limit: number) => rows.slice(0, limit),
    };
    return cursor;
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: {
      get,
      insert: vi.fn(async (table: string, value: Record<string, unknown>) => {
        const id = `${table}-new`;
        tables[table].push({ ...value, _id: id });
        return id;
      }),
      normalizeId: (table: string, id: string) =>
        tables[table]?.some((row) => row._id === id) ? id : null,
      system: {
        normalizeId: (table: string, id: string) =>
          table === "_storage" && (id === "storage-new" || id === "storage-old") ? id : null,
        get: async (_table: string, id: string) =>
          id === "storage-new"
            ? { _id: id, _creationTime: now, contentType: "application/pdf", size: 1024 }
            : null,
      },
      query: vi.fn(cursorFor),
      patch: vi.fn(async (tableOrId: string, idOrPatch: string | Record<string, unknown>, patch?: Record<string, unknown>) => {
        const id = patch && typeof idOrPatch === "string" ? idOrPatch : tableOrId;
        const values = patch ?? (typeof idOrPatch === "string" ? {} : idOrPatch);
        const row = Object.values(tables).flat().find((item) => item._id === id);
        if (!row) throw new Error("not found");
        Object.assign(row, values);
      }),
      delete: vi.fn(async (tableOrId: string, id?: string) => {
        const targetId = id ?? tableOrId;
        for (const [table, rows] of Object.entries(tables)) {
          const index = rows.findIndex((row) => row._id === targetId);
          if (index !== -1) rows.splice(index, 1);
          tables[table] = rows;
        }
      }),
    },
    runMutation: vi.fn(async () => undefined),
    storage: { delete: deletedStorage },
  };
  return { ctx, tables, deletedStorage };
}

async function invoke(fn: unknown, ctx: unknown, args: Record<string, unknown>) {
  return (fn as unknown as Handler)._handler(ctx, args);
}

describe("expense attachment lifecycle", () => {
  it("deletes an unreferenced receipt after removing its expense record", async () => {
    const { ctx, tables, deletedStorage } = fixture();
    await invoke(remove, ctx, { id: "expense-a" });
    expect(tables.expenses).toHaveLength(0);
    expect(deletedStorage).toHaveBeenCalledWith("storage-old");
  });

  it("preserves an attachment still referenced by an asset in another tenant", async () => {
    const { ctx, deletedStorage } = fixture(true);
    await invoke(remove, ctx, { id: "expense-a" });
    expect(deletedStorage).not.toHaveBeenCalled();
  });

  it("deletes an unreferenced prior receipt after a successful replacement", async () => {
    const { ctx, tables, deletedStorage } = fixture();
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      await invoke(update, ctx, {
        id: "expense-a",
        attachmentId: "storage-new",
        attachmentIntentId: "intent-a",
      });
    } finally {
      Date.now = originalNow;
    }
    expect(tables.expenses[0].attachmentId).toBe("storage-new");
    expect(deletedStorage).toHaveBeenCalledWith("storage-old");
  });
});
