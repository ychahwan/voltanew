import { describe, expect, it } from "vitest";
import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import {
  allocateBillNumber,
  assignMissingNumbers,
  assignMissingNumbersInternal,
  MAX_ATOMIC_NUMBER_BACKFILL_BILLS,
  numberingStatus,
} from "../billNumbers";

type Row = Record<string, unknown> & { _id: string };

function fixture(existingNumbers: Array<number | undefined>, counterValue?: number) {
  const bills: Row[] = existingNumbers.map((number, index) => ({
    _id: `bill-${index}`, tenantId: "tenant-a", number,
    clientId: "client-a", year: 2026 + Math.floor(index / 12), month: index % 12 + 1,
    currency: "USD", total: 100, status: "open", createdAt: index + 1,
    dueDate: 123,
  }));
  const counters: Row[] = counterValue === undefined ? [] : [{
    _id: "counter-a", key: "tenant-a:bill_number", value: counterValue,
  }];
  const users: Row[] = [{ _id: "admin", tenantId: "tenant-a", role: "tenant_admin" }];
  const tables: Record<string, Row[]> = {
    bills, counters,
    clients: [{ _id: "client-a", tenantId: "tenant-a", status: "active" }],
    users,
    tenants: [{ _id: "tenant-a", archived: false }],
    settings: [],
  };
  const ctx = {
    auth: { getUserIdentity: async () => ({ subject: "admin" }) },
    db: {
      get: async (tableOrId: string, maybeId?: string) => {
        if (maybeId !== undefined) {
          return (tables[tableOrId] ?? []).find((row) => row._id === maybeId) ?? null;
        }
        return Object.values(tables).flat().find((row) => row._id === tableOrId) ?? null;
      },
      query: (table: string) => {
        let rows = [...(tables[table] ?? [])];
        const cursor = {
          withIndex: (_index: string, apply: (q: unknown) => unknown) => {
            const q = { eq: (field: string, value: unknown) => {
              rows = rows.filter((row) => row[field] === value);
              return q;
            } };
            apply(q);
            return cursor;
          },
          order: (direction: string) => {
            if (direction !== "desc") throw new Error("Expected descending bill number lookup");
            rows.sort((a, b) => Number(b.number ?? -1) - Number(a.number ?? -1));
            return cursor;
          },
          first: async () => rows[0] ?? null,
          unique: async () => rows[0] ?? null,
          collect: async () => rows,
          take: async (count: number) => rows.slice(0, count),
        };
        return cursor;
      },
      insert: async (_table: string, row: Record<string, unknown>) => {
        counters.push({ _id: "counter-a", ...row });
        return "counter-a";
      },
      patch: async (tableOrId: string, idOrPatch: string | Record<string, unknown>, maybePatch?: Record<string, unknown>) => {
        const id = maybePatch ? idOrPatch as string : tableOrId;
        const patch = maybePatch ?? idOrPatch as Record<string, unknown>;
        const row = Object.values(tables).flat().find((candidate) => candidate._id === id);
        if (!row) throw new Error("Row not found");
        Object.assign(row, patch);
      },
      replace: async () => { throw new Error("Unexpected replace"); },
      delete: async () => { throw new Error("Unexpected delete"); },
      normalizeId: (table: string, id: string) =>
        (tables[table] ?? []).some((row) => row._id === id) ? id : null,
      system: undefined,
      vars: undefined,
    },
  };
  return { ctx: ctx as unknown as MutationCtx, bills, counters, users, tenants: tables.tenants };
}

const tenantId = "tenant-a" as Id<"tenants">;

describe("tenant bill number allocation", () => {
  it("starts after historical numbered bills when no counter exists", async () => {
    const { ctx, bills, counters } = fixture([undefined, 4, 9]);
    bills.push({ _id: "foreign-bill", tenantId: "tenant-b", number: 99 });
    await expect(allocateBillNumber(ctx, tenantId)).resolves.toBe(10);
    expect(counters[0]).toMatchObject({ key: "tenant-a:bill_number", value: 10 });
  });

  it("advances past a lagging counter and remains monotonic on retry", async () => {
    const { ctx, counters } = fixture([3, 12], 5);
    await expect(allocateBillNumber(ctx, tenantId)).resolves.toBe(13);
    await expect(allocateBillNumber(ctx, tenantId)).resolves.toBe(14);
    expect(counters[0].value).toBe(14);
  });

  it("rejects unsafe counter values rather than issuing a duplicate", async () => {
    const { ctx, counters } = fixture([2], Number.MAX_SAFE_INTEGER + 1);
    await expect(allocateBillNumber(ctx, tenantId)).rejects.toThrow(/number history is invalid/);
    expect(counters[0].value).toBe(Number.MAX_SAFE_INTEGER + 1);
  });

  it("public backfill starts above a counter reserved beyond existing bills", async () => {
    const { ctx, bills, counters } = fixture([2, undefined, undefined], 10);
    const result = await (assignMissingNumbers as unknown as {
      _handler: (context: unknown, args: object) => Promise<{ assigned: number }>;
    })._handler(ctx, {});
    expect(result.assigned).toBe(2);
    expect(bills.map((bill) => bill.number)).toEqual([2, 11, 12]);
    expect(counters[0].value).toBe(12);
  });

  it("internal backfill uses the same reserved counter and chronological order", async () => {
    const { ctx, bills, counters } = fixture([undefined, undefined, 5], 20);
    const result = await (assignMissingNumbersInternal as unknown as {
      _handler: (context: unknown, args: { tenantId: string }) => Promise<{ assigned: number }>;
    })._handler(ctx, { tenantId: "tenant-a" });
    expect(result.assigned).toBe(2);
    expect(bills.map((bill) => bill.number)).toEqual([21, 22, 5]);
    expect(counters[0].value).toBe(22);
  });

  it("rejects duplicate legacy numbers before backfill writes", async () => {
    const { ctx, bills, counters } = fixture([7, 7, undefined], 8);
    await expect((assignMissingNumbers as unknown as {
      _handler: (context: unknown, args: object) => Promise<unknown>;
    })._handler(ctx, {})).rejects.toThrow(/Existing bill numbers require review/);
    expect(bills.map((bill) => bill.number)).toEqual([7, 7, undefined]);
    expect(counters[0].value).toBe(8);
  });

  it("denies an office operator before changing numbers", async () => {
    const { ctx, users, bills } = fixture([undefined, 4]);
    users[0].role = "office_operator";
    await expect((assignMissingNumbers as unknown as {
      _handler: (context: unknown, args: object) => Promise<unknown>;
    })._handler(ctx, {})).rejects.toThrow(/Forbidden/);
    expect(bills[0].number).toBeUndefined();
  });

  it("does not number another tenant's bills", async () => {
    const { ctx, users, bills, counters, tenants } = fixture([undefined, 4]);
    users[0].tenantId = "tenant-b";
    tenants.push({ _id: "tenant-b", archived: false });
    await expect((assignMissingNumbers as unknown as {
      _handler: (context: unknown, args: object) => Promise<unknown>;
    })._handler(ctx, {})).resolves.toEqual({ assigned: 0 });
    expect(bills[0].number).toBeUndefined();
    expect(counters).toHaveLength(0);
  });

  it("fails closed before writing when atomic backfill would exceed its bounded history", async () => {
    const { ctx, bills, counters } = fixture(
      Array.from({ length: MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1 }, (_, index) =>
        index === 0 ? undefined : index,
      ),
    );
    await expect((assignMissingNumbers as unknown as {
      _handler: (context: unknown, args: object) => Promise<unknown>;
    })._handler(ctx, {})).rejects.toThrow(/too large for atomic numbering/);
    expect(bills[0].number).toBeUndefined();
    expect(counters).toHaveLength(0);
  });

  it("applies the same large-history bound to trusted internal backfill", async () => {
    const { ctx, bills } = fixture(
      Array.from({ length: MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1 }, () => undefined),
    );
    await expect((assignMissingNumbersInternal as unknown as {
      _handler: (context: unknown, args: { tenantId: string }) => Promise<unknown>;
    })._handler(ctx, { tenantId: "tenant-a" })).rejects.toThrow(/too large for atomic numbering/);
    expect(bills.every((bill) => bill.number === undefined)).toBe(true);
  });

  it("uses an indexed missing-number lookup for large histories without reporting sample counts as totals", async () => {
    const { ctx } = fixture(
      Array.from({ length: MAX_ATOMIC_NUMBER_BACKFILL_BILLS + 1 }, (_, index) =>
        index === 0 ? undefined : index,
      ),
    );
    const result = await (numberingStatus as unknown as {
      _handler: (context: unknown, args: object) => Promise<{
        hasMissing: boolean;
        requiresManualReview: boolean;
        totalBills: number | null;
        unnumbered: number | null;
        maxNumber: number;
      }>;
    })._handler(ctx, {});
    expect(result).toMatchObject({
      hasMissing: true,
      requiresManualReview: true,
      totalBills: null,
      unnumbered: null,
      maxNumber: MAX_ATOMIC_NUMBER_BACKFILL_BILLS,
    });
  });

  it("flags duplicate legacy numbers and unsafe counters for review before offering a next number", async () => {
    const invokeStatus = (context: MutationCtx) => (numberingStatus as unknown as {
      _handler: (ctx: unknown, args: object) => Promise<{
        reviewReason: string | null;
        nextNumber: number | null;
        hasMissing: boolean;
      }>;
    })._handler(context, {});

    const duplicate = fixture([7, 7, undefined], 8);
    await expect(invokeStatus(duplicate.ctx)).resolves.toMatchObject({
      reviewReason: "invalid_sequence", nextNumber: null, hasMissing: true,
    });

    const unsafeCounter = fixture([1], Number.MAX_SAFE_INTEGER);
    await expect(invokeStatus(unsafeCounter.ctx)).resolves.toMatchObject({
      reviewReason: "invalid_sequence", nextNumber: null, hasMissing: false,
    });
  });

  it("keeps numbering status admin-only and tenant-scoped", async () => {
    const invokeStatus = (context: MutationCtx) => (numberingStatus as unknown as {
      _handler: (ctx: unknown, args: object) => Promise<{ totalBills: number | null; maxNumber: number }>;
    })._handler(context, {});
    const denied = fixture([4, undefined]);
    denied.users[0].role = "office_operator";
    await expect(invokeStatus(denied.ctx)).rejects.toThrow(/Forbidden/);

    const foreign = fixture([4, undefined]);
    foreign.users[0].tenantId = "tenant-b";
    foreign.tenants.push({ _id: "tenant-b", archived: false });
    await expect(invokeStatus(foreign.ctx)).resolves.toMatchObject({ totalBills: 0, maxNumber: 0 });
  });
});
