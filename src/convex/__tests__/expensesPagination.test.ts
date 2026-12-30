import { describe, expect, it, vi } from "vitest";
import { list, listPage } from "../expenses";

type Row = Record<string, unknown> & { _id: string };
type Handler = {
  _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

function fixture(expenses: Row[]) {
  const users: Row[] = [
    { _id: "user-a", role: "tenant_admin", tenantId: "tenant-a", name: "Admin" },
    { _id: "user-b", role: "office_operator", tenantId: "tenant-b", name: "Other" },
  ];
  const tenants: Row[] = [
    { _id: "tenant-a", archived: false },
    { _id: "tenant-b", archived: false },
  ];
  const categories: Row[] = [
    { _id: "category-a", tenantId: "tenant-a", name: "Fuel", icon: "Fuel", color: "amber" },
    { _id: "category-b", tenantId: "tenant-b", name: "Secret", icon: "Tag", color: "slate" },
  ];
  const uploadIntents: Row[] = [{
    _id: "intent-a", tenantId: "tenant-a", userId: "user-a", kind: "expenseAttachment",
    storageId: "storage-a", createdAt: 1, expiresAt: 100, consumedAt: 2, state: "consumed",
  }];
  const get = vi.fn(async (id: string) =>
    [...users, ...tenants, ...categories, ...expenses, ...uploadIntents].find((row) => row._id === id) ?? null,
  );
  const query = vi.fn((table: string) => {
    let selected = table === "expenses" ? [...expenses] : table === "uploadIntents" ? [...uploadIntents] : [];
    const cursor = {
      withIndex: (index: string, select: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
        expect(index).toBe(table === "expenses" ? "by_tenant_date" : "by_storage");
        const q = { eq: (field: string, value: unknown) => {
          selected = selected.filter((row) => row[field] === value);
          return q;
        } };
        select(q);
        return cursor;
      },
      order: (direction: "asc" | "desc") => {
        selected.sort((a, b) => {
          const date = String(a.date).localeCompare(String(b.date));
          return (direction === "desc" ? -date : date) ||
            (direction === "desc" ? Number(b.createdAt) - Number(a.createdAt) : Number(a.createdAt) - Number(b.createdAt));
        });
        return cursor;
      },
      take: async (count: number) => selected.slice(0, count),
      first: async () => selected[0] ?? null,
      paginate: async ({ numItems, cursor: pageCursor }: { numItems: number; cursor: string | null }) => {
        const start = pageCursor ? Number(pageCursor) : 0;
        const end = Math.min(start + numItems, selected.length);
        return {
          page: selected.slice(start, end),
          isDone: end >= selected.length,
          continueCursor: String(end),
        };
      },
    };
    return cursor;
  });
  const getUrl = vi.fn(async () => "https://storage.test/attachment");
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "user-a" }) },
    db: { get, query },
    storage: { getUrl },
  };
  return { ctx, query, get, getUrl };
}

const invoke = (fn: unknown, ctx: unknown, args: Record<string, unknown>) =>
  (fn as Handler)._handler(ctx, args);

function expense(index: number, tenantId = "tenant-a"): Row {
  return {
    _id: `expense-${tenantId}-${index}`,
    tenantId,
    categoryId: tenantId === "tenant-a" ? "category-a" : "category-b",
    amount: 100 + index,
    currency: "USD",
    date: `2026-${String(12 - Math.floor(index / 31)).padStart(2, "0")}-${String((index % 28) + 1).padStart(2, "0")}`,
    recordedBy: tenantId === "tenant-a" ? "user-a" : "user-b",
    createdAt: index,
    attachmentId: index === 0 ? "storage-a" : undefined,
  };
}

describe("tenant-scoped expense pagination", () => {
  it("pages only indexed tenant expenses and enriches attachments for the visible page", async () => {
    const { ctx, query, getUrl } = fixture([
      ...Array.from({ length: 130 }, (_, index) => expense(index)),
      expense(61, "tenant-b"),
    ]);
    const first = await invoke(listPage, ctx, {
      paginationOpts: { numItems: 100, cursor: null },
    }) as { page: Row[]; isDone: boolean; continueCursor: string };
    expect(first.page).toHaveLength(100);
    expect(first.page.every((row) => row.tenantId === "tenant-a")).toBe(true);
    expect(String(first.page[0]?.date).localeCompare(String(first.page[99]?.date))).toBeGreaterThanOrEqual(0);
    expect(first.isDone).toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
    expect(getUrl).toHaveBeenCalledTimes(1);

    const second = await invoke(listPage, ctx, {
      paginationOpts: { numItems: 100, cursor: first.continueCursor },
    }) as { page: Row[]; isDone: boolean };
    expect(second.page).toHaveLength(30);
    expect(second.page.every((row) => row.tenantId === "tenant-a")).toBe(true);
    expect(second.isDone).toBe(true);
    expect(getUrl).toHaveBeenCalledTimes(1);
  });

  it("fails closed for legacy one-shot consumers above the compatibility cap", async () => {
    const { ctx } = fixture(Array.from({ length: 1_001 }, (_, index) => expense(index)));
    await expect(invoke(list, ctx, {})).rejects.toThrow(/one-shot limit/);
  });
});
