import { DirectAggregate, TableAggregate } from "@convex-dev/aggregate";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";

/**
 * Tenant payment totals for the Collections summary.
 *
 * This uses its own configured Aggregate component and is namespace-scoped
 * by tenant; currency/status tuple bounds keep each summary exact.
 */
const paymentsByCurrencyAndStatus = new TableAggregate<{
  Namespace: Id<"tenants">;
  Key: [Doc<"payments">["currency"], Doc<"payments">["status"]];
  DataModel: DataModel;
  TableName: "payments";
}>(components.paymentTotals, {
  namespace: (payment) => payment.tenantId,
  sortKey: (payment) => [payment.currency, payment.status],
  sumValue: (payment) => payment.amount,
});

/**
 * Period analytics share the paymentTotals component but use disjoint,
 * tagged keys. This keeps the existing all-time payment index intact while
 * adding O(log n) bill-period totals without reading invoice/payment history.
 * All keys remain tenant-namespaced; the tags prevent collisions with the
 * existing [currency, status] payment keys.
 */
type PeriodAnalyticsKey =
  | ["bill", number, number, Doc<"bills">["currency"], Doc<"bills">["status"]]
  | ["billDirectory", number, number]
  | ["payment", number, number, Doc<"payments">["currency"], Doc<"payments">["method"]]
  | ["billPayment", Id<"bills">]
  | ["clientBill", Id<"clients">, Doc<"bills">["currency"]]
  | ["clientPayment", Id<"clients">, Doc<"payments">["currency"]]
  | ["overdue", Doc<"bills">["currency"]]
  | ["overdue", Doc<"bills">["currency"], number]
  | ["expenseDate", Doc<"expenses">["currency"], string]
  | ["expenseStatusDate", NonNullable<Doc<"expenses">["status"]>, Doc<"expenses">["currency"], string]
  | ["expenseMonth", Doc<"expenses">["currency"], number]
  | ["expenseStatusMonth", NonNullable<Doc<"expenses">["status"]>, Doc<"expenses">["currency"], number]
  | ["expenseCategory", Doc<"expenses">["currency"], Id<"expenseCategories">];

const periodAnalytics = new DirectAggregate<{
  Namespace: Id<"tenants">;
  Key: PeriodAnalyticsKey;
  Id: string;
}>(components.paymentTotals);

function billPeriodKey(bill: Doc<"bills">): PeriodAnalyticsKey | null {
  if (bill.status === "void") return null;
  return ["bill", bill.year, bill.month, bill.currency, bill.status];
}

function billDirectoryKey(bill: Doc<"bills">): PeriodAnalyticsKey {
  return ["billDirectory", bill.year, bill.month];
}

function isBillDirectoryKey(
  key: PeriodAnalyticsKey,
): key is ["billDirectory", number, number] {
  return key[0] === "billDirectory";
}

function clientBillKey(bill: Doc<"bills">): PeriodAnalyticsKey | null {
  if (bill.status === "void") return null;
  return ["clientBill", bill.clientId, bill.currency];
}

function overdueBillKey(bill: Doc<"bills">): PeriodAnalyticsKey | null {
  if (bill.dueDate === undefined || (bill.status !== "open" && bill.status !== "partial")) return null;
  return ["overdue", bill.currency, bill.dueDate];
}

async function currentOverdueAmount(ctx: MutationCtx, bill: Doc<"bills">) {
  if (!overdueBillKey(bill)) return null;
  if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
    throw new Error("Overdue analytics contain an invalid bill amount");
  }
  const paid = await periodAnalytics.sum(ctx, {
    namespace: bill.tenantId,
    bounds: { eq: ["billPayment", bill._id] },
  });
  const due = bill.total - paid;
  if (!Number.isSafeInteger(paid) || paid < 0 || !Number.isSafeInteger(due) || due < 0) {
    throw new Error("Overdue analytics contain inconsistent approved payments");
  }
  return due > 0 ? due : null;
}

async function deleteOverdueContribution(ctx: MutationCtx, bill: Doc<"bills">) {
  const key = overdueBillKey(bill);
  if (!key) return;
  await periodAnalytics.deleteIfExists(ctx, {
    namespace: bill.tenantId,
    key,
    id: bill._id,
  });
}

async function insertOverdueContribution(ctx: MutationCtx, bill: Doc<"bills">) {
  const key = overdueBillKey(bill);
  if (!key) return;
  const amount = await currentOverdueAmount(ctx, bill);
  if (amount === null) return;
  await periodAnalytics.insertIfDoesNotExist(ctx, {
    namespace: bill.tenantId,
    key,
    id: bill._id,
    sumValue: amount,
  });
}

async function paymentPeriodContribution(
  ctx: MutationCtx,
  payment: Doc<"payments">,
) {
  if (payment.status !== "approved") return null;
  if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
    throw new Error("Period analytics contain an invalid payment amount");
  }
  const bill = await ctx.db.get(payment.billId);
  if (!bill || bill.tenantId !== payment.tenantId || bill.clientId !== payment.clientId ||
    bill.currency !== payment.currency) {
    throw new Error("Period analytics contain an inconsistent payment/bill relationship");
  }
  if (bill.status === "void") {
    throw new Error("An approved payment is linked to a void bill");
  }
  return [
        {
        namespace: payment.tenantId,
        key: ["payment", bill.year, bill.month, payment.currency, payment.method] as PeriodAnalyticsKey,
        id: payment._id,
        sumValue: payment.amount,
        },
        {
          namespace: payment.tenantId,
          key: ["billPayment", bill._id] as PeriodAnalyticsKey,
          id: payment._id,
          sumValue: payment.amount,
        },
        {
          namespace: payment.tenantId,
          key: ["clientPayment", payment.clientId, payment.currency] as PeriodAnalyticsKey,
          id: payment._id,
          sumValue: payment.amount,
        },
      ];
}

export const billPeriodAnalyticsTrigger = async (
  ctx: MutationCtx,
  change: {
    id: Id<"bills">;
    oldDoc: Doc<"bills"> | null;
    newDoc: Doc<"bills"> | null;
    operation: "insert" | "update" | "delete";
  },
) => {
  const nextBill = change.newDoc;
  if (nextBill && (!Number.isSafeInteger(nextBill.total) || nextBill.total < 0 ||
    !Number.isInteger(nextBill.year) || nextBill.year < 1900 || nextBill.year > 9999 ||
    !Number.isInteger(nextBill.month) || nextBill.month < 1 || nextBill.month > 12)) {
    throw new Error("Bill period analytics require a valid period and non-negative integer cents");
  }
  if (nextBill) {
    const client = await ctx.db.get(nextBill.clientId);
    if (!client || client.tenantId !== nextBill.tenantId) {
      throw new Error("Bill period analytics contain an inconsistent client relationship");
    }
  }
  const oldKey = change.oldDoc ? billPeriodKey(change.oldDoc) : null;
  const newKey = change.newDoc ? billPeriodKey(change.newDoc) : null;
  const oldDirectoryKey = change.oldDoc ? billDirectoryKey(change.oldDoc) : null;
  const newDirectoryKey = change.newDoc ? billDirectoryKey(change.newDoc) : null;
  const directoryKeyChanged = JSON.stringify(oldDirectoryKey) !== JSON.stringify(newDirectoryKey);
  if (oldKey && newKey && JSON.stringify(oldKey) === JSON.stringify(newKey) &&
    change.oldDoc?.total === change.newDoc?.total &&
    change.oldDoc?.clientId === change.newDoc?.clientId &&
    change.oldDoc?.tenantId === change.newDoc?.tenantId &&
    change.oldDoc?.dueDate === change.newDoc?.dueDate) return;

  if (change.newDoc?.status === "void") {
    const payment = await ctx.db.query("payments")
      .withIndex("by_bill", (q) => q.eq("billId", change.id))
      .first();
    if (payment) throw new Error("A bill with payment history cannot enter the void rollup state");
  }

  if (oldKey && change.oldDoc) {
    await periodAnalytics.deleteIfExists(ctx, {
      namespace: change.oldDoc.tenantId,
      key: oldKey,
      id: change.oldDoc._id,
    });
  }
  if (newKey && change.newDoc) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: change.newDoc.tenantId,
      key: newKey,
      id: change.newDoc._id,
      sumValue: change.newDoc.total,
    });
  }

  const oldClientKey = change.oldDoc ? clientBillKey(change.oldDoc) : null;
  const newClientKey = change.newDoc ? clientBillKey(change.newDoc) : null;
  if (oldClientKey && change.oldDoc) {
    await periodAnalytics.deleteIfExists(ctx, {
      namespace: change.oldDoc.tenantId,
      key: oldClientKey,
      id: change.oldDoc._id,
    });
  }
  if (newClientKey && change.newDoc) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: change.newDoc.tenantId,
      key: newClientKey,
      id: change.newDoc._id,
      sumValue: change.newDoc.total,
    });
  }

  if (change.oldDoc) await deleteOverdueContribution(ctx, change.oldDoc);
  if (change.newDoc) await insertOverdueContribution(ctx, change.newDoc);

  if (oldDirectoryKey && directoryKeyChanged && change.oldDoc) {
    await periodAnalytics.deleteIfExists(ctx, {
      namespace: change.oldDoc.tenantId,
      key: oldDirectoryKey,
      id: change.oldDoc._id,
    });
  }
  if (newDirectoryKey && directoryKeyChanged && change.newDoc) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: change.newDoc.tenantId,
      key: newDirectoryKey,
      id: change.newDoc._id,
    });
  }
};

export const paymentPeriodAnalyticsTrigger = async (
  ctx: MutationCtx,
  change: {
    id: Id<"payments">;
    oldDoc: Doc<"payments"> | null;
    newDoc: Doc<"payments"> | null;
    operation: "insert" | "update" | "delete";
  },
) => {
  const oldContribution = change.oldDoc
    ? await paymentPeriodContribution(ctx, change.oldDoc)
    : null;
  const newContribution = change.newDoc
    ? await paymentPeriodContribution(ctx, change.newDoc)
    : null;
  if (!oldContribution && !newContribution) return;
  const sameContribution = oldContribution && newContribution &&
    oldContribution.length === newContribution.length &&
    oldContribution.every((item, index) => {
      const next = newContribution[index];
      return next && item.namespace === next.namespace && item.sumValue === next.sumValue &&
        JSON.stringify(item.key) === JSON.stringify(next.key);
    });
  if (sameContribution) return;

  const affectedBillIds = new Set<Id<"bills">>();
  if (change.oldDoc) affectedBillIds.add(change.oldDoc.billId);
  if (change.newDoc) affectedBillIds.add(change.newDoc.billId);
  const affectedBills = await Promise.all([...affectedBillIds].map((id) => ctx.db.get(id)));
  for (const bill of affectedBills) {
    if (bill) await deleteOverdueContribution(ctx, bill);
  }

  for (const item of oldContribution ?? []) await periodAnalytics.deleteIfExists(ctx, item);
  for (const item of newContribution ?? []) await periodAnalytics.insertIfDoesNotExist(ctx, item);

  for (const bill of affectedBills) {
    if (bill) await insertOverdueContribution(ctx, bill);
  }
};

function isIsoExpenseDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
}

function expenseAnalyticsKeys(expense: Doc<"expenses">): PeriodAnalyticsKey[] {
  const status = expense.status ?? "pending";
  const month = Number(expense.date.slice(5, 7));
  return [
    ["expenseDate", expense.currency, expense.date],
    ["expenseStatusDate", status, expense.currency, expense.date],
    ["expenseMonth", expense.currency, month],
    ["expenseStatusMonth", status, expense.currency, month],
    ["expenseCategory", expense.currency, expense.categoryId],
  ];
}

export async function countTenantExpenseRecords(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  args: {
    year?: number;
    month?: number;
    currency?: Doc<"expenses">["currency"];
    status?: NonNullable<Doc<"expenses">["status"]>;
  },
) {
  const currencies = args.currency ? [args.currency] : ["USD", "LBP"] as const;
  const statuses: Array<NonNullable<Doc<"expenses">["status"]> | undefined> =
    args.status ? [args.status] : [undefined];
  const countQueries: Parameters<typeof periodAnalytics.countBatch>[1] = [];

  for (const currency of currencies) {
    if (args.month !== undefined && args.year === undefined) {
      for (const status of statuses) {
        countQueries.push({
          namespace: tenantId,
          bounds: {
            eq: (status
              ? ["expenseStatusMonth", status, currency, args.month]
              : ["expenseMonth", currency, args.month]) as PeriodAnalyticsKey,
          },
        });
      }
      continue;
    }

    const month = args.month === undefined ? undefined : String(args.month).padStart(2, "0");
    const lowerDate = args.year === undefined
      ? "0000-01-01"
      : `${args.year}-${month ?? "01"}-01`;
    const upperDate = args.year === undefined
      ? "9999-12-31"
      : `${args.year}-${month ?? "12"}-${month ? "31" : "31"}`;
    for (const status of statuses) {
      const statusKey = status === undefined
        ? ["expenseDate", currency, lowerDate] as PeriodAnalyticsKey
        : ["expenseStatusDate", status, currency, lowerDate] as PeriodAnalyticsKey;
      const statusUpperKey = status === undefined
        ? ["expenseDate", currency, upperDate] as PeriodAnalyticsKey
        : ["expenseStatusDate", status, currency, upperDate] as PeriodAnalyticsKey;
      countQueries.push({
        namespace: tenantId,
        bounds: {
          lower: { key: statusKey, inclusive: true },
          upper: { key: statusUpperKey, inclusive: true },
        },
      });
    }
  }

  const counts = await periodAnalytics.countBatch(ctx, countQueries);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error("Expense directory count exceeds the safe integer range");
  }
  return total;
}

async function validateExpenseForAnalytics(ctx: MutationCtx, expense: Doc<"expenses">) {
  if (!Number.isSafeInteger(expense.amount) || expense.amount <= 0 ||
    !isIsoExpenseDate(expense.date)) {
    throw new Error("Expense analytics contain an invalid amount or date");
  }
  const category = await ctx.db.get(expense.categoryId);
  if (!category || category.tenantId !== expense.tenantId) {
    throw new Error("Expense analytics contain an inconsistent category relationship");
  }
}

/** Keep date-window and category expense sums transactionally aligned with source rows. */
export const expenseAnalyticsTrigger = async (
  ctx: MutationCtx,
  change: {
    id: Id<"expenses">;
    oldDoc: Doc<"expenses"> | null;
    newDoc: Doc<"expenses"> | null;
    operation: "insert" | "update" | "delete";
  },
) => {
  const { oldDoc, newDoc } = change;
  if (newDoc) await validateExpenseForAnalytics(ctx, newDoc);
  if (oldDoc && newDoc && oldDoc.tenantId === newDoc.tenantId &&
    oldDoc.categoryId === newDoc.categoryId && oldDoc.amount === newDoc.amount &&
    oldDoc.currency === newDoc.currency && oldDoc.date === newDoc.date &&
    (oldDoc.status ?? "pending") === (newDoc.status ?? "pending")) return;

  for (const expense of oldDoc ? [oldDoc] : []) {
    for (const key of expenseAnalyticsKeys(expense)) {
      await periodAnalytics.deleteIfExists(ctx, {
        namespace: expense.tenantId,
        key,
        id: expense._id,
      });
    }
  }
  for (const expense of newDoc ? [newDoc] : []) {
    for (const key of expenseAnalyticsKeys(expense)) {
      await periodAnalytics.insertIfDoesNotExist(ctx, {
        namespace: expense.tenantId,
        key,
        id: expense._id,
        sumValue: expense.amount,
      });
    }
  }
};

export async function indexExpenseForAnalyticsBackfill(
  ctx: MutationCtx,
  expense: Doc<"expenses">,
) {
  await validateExpenseForAnalytics(ctx, expense);
  for (const key of expenseAnalyticsKeys(expense)) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: expense.tenantId,
      key,
      id: expense._id,
      sumValue: expense.amount,
    });
  }
}

export async function indexExpenseDirectoryForBackfill(
  ctx: MutationCtx,
  expense: Doc<"expenses">,
) {
  await validateExpenseForAnalytics(ctx, expense);
  const status = expense.status ?? "pending";
  const month = Number(expense.date.slice(5, 7));
  const keys: PeriodAnalyticsKey[] = [
    ["expenseStatusDate", status, expense.currency, expense.date],
    ["expenseMonth", expense.currency, month],
    ["expenseStatusMonth", status, expense.currency, month],
  ];
  for (const key of keys) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: expense.tenantId,
      key,
      id: expense._id,
    });
  }
}

function minimumExpenseDateForWindow(now: number, days: number): string {
  const cutoff = now - days * 86_400_000;
  const cutoffDate = new Date(cutoff);
  const cutoffMidnight = Date.UTC(
    cutoffDate.getUTCFullYear(),
    cutoffDate.getUTCMonth(),
    cutoffDate.getUTCDate(),
  );
  const firstIncludedMidnight = cutoffMidnight < cutoff
    ? cutoffMidnight + 86_400_000
    : cutoffMidnight;
  return new Date(firstIncludedMidnight).toISOString().slice(0, 10);
}

/** Exact currency-separated rolling date windows without scanning expense history. */
export async function queryTenantExpenseSummary(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  now: number,
) {
  const currencies = ["USD", "LBP"] as const;
  const windows = ["day", "week", "month"] as const;
  const days = { day: 1, week: 7, month: 31 } as const;
  const requests = windows.flatMap((window) => currencies.map((currency) => ({
    namespace: tenantId,
    bounds: {
      lower: {
        key: ["expenseDate", currency, minimumExpenseDateForWindow(now, days[window])] as PeriodAnalyticsKey,
        inclusive: true,
      },
      upper: {
        key: ["expenseDate", currency, new Date(now).toISOString().slice(0, 10)] as PeriodAnalyticsKey,
        inclusive: true,
      },
    },
  })));
  const totals = await periodAnalytics.sumBatch(ctx, requests);
  if (totals.some((total) => !Number.isSafeInteger(total) || total < 0)) {
    throw new Error("Expense summary aggregate contains an invalid total");
  }
  return {
    available: true as const,
    day: totals[0]!,
    dayLbp: totals[1]!,
    week: totals[2]!,
    weekLbp: totals[3]!,
    month: totals[4]!,
    monthLbp: totals[5]!,
    currency: "USD" as const,
  };
}

/** Exact USD category sums; the caller bounds the small tenant category directory. */
export async function queryTenantExpenseCategorySums(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  categories: readonly Doc<"expenseCategories">[],
) {
  const totals = await periodAnalytics.sumBatch(ctx, categories.map((category) => ({
    namespace: tenantId,
    bounds: { eq: ["expenseCategory", "USD", category._id] as PeriodAnalyticsKey },
  })));
  if (totals.some((total) => !Number.isSafeInteger(total) || total < 0)) return null;
  return categories.map((category, index) => ({
    categoryId: category._id,
    name: category.name,
    amount: totals[index]!,
  }));
}

export async function indexBillForPeriodBackfill(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
    throw new Error("Bill period totals contain an invalid amount");
  }
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Bill period totals contain an inconsistent client relationship");
  }
  const key = billPeriodKey(bill);
  if (key) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: bill.tenantId,
      key,
      id: bill._id,
      sumValue: bill.total,
    });
  }
  const clientKey = clientBillKey(bill);
  if (clientKey) {
    await periodAnalytics.insertIfDoesNotExist(ctx, {
      namespace: bill.tenantId,
      key: clientKey,
      id: bill._id,
      sumValue: bill.total,
    });
  }
}

/** Directory includes every bill state, including void bills, like the legacy query. */
export async function indexBillForDirectoryBackfill(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  if (!Number.isInteger(bill.year) || bill.year < 1900 || bill.year > 9999 ||
    !Number.isInteger(bill.month) || bill.month < 1 || bill.month > 12) {
    throw new Error("Bill period directory contains an invalid year or month");
  }
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Bill period directory contains an inconsistent client relationship");
  }
  await periodAnalytics.insertIfDoesNotExist(ctx, {
    namespace: bill.tenantId,
    key: billDirectoryKey(bill),
    id: bill._id,
  });
}

export async function indexBillForClientBalanceBackfill(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
    throw new Error("Client balance totals contain an invalid bill amount");
  }
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Client balance totals contain an inconsistent bill/client relationship");
  }
  const key = clientBillKey(bill);
  if (!key) return;
  await periodAnalytics.insertIfDoesNotExist(ctx, {
    namespace: bill.tenantId,
    key,
    id: bill._id,
    sumValue: bill.total,
  });
}

export async function indexOverdueBillForBackfill(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
    throw new Error("Overdue totals contain an invalid bill amount");
  }
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Overdue totals contain an inconsistent bill/client relationship");
  }
  const key = overdueBillKey(bill);
  if (!key) return;
  const amount = await currentOverdueAmount(ctx, bill);
  if (amount === null) {
    await periodAnalytics.deleteIfExists(ctx, {
      namespace: bill.tenantId,
      key,
      id: bill._id,
    });
    return;
  }
  await periodAnalytics.replaceOrInsert(
    ctx,
    { namespace: bill.tenantId, key, id: bill._id },
    { namespace: bill.tenantId, key, sumValue: amount },
  );
}

export async function indexPaymentForPeriodBackfill(
  ctx: MutationCtx,
  payment: Doc<"payments">,
) {
  const contribution = await paymentPeriodContribution(ctx, payment);
  for (const item of contribution ?? []) {
    await periodAnalytics.insertIfDoesNotExist(ctx, item);
  }
}

export async function indexPaymentForClientBalanceBackfill(
  ctx: MutationCtx,
  payment: Doc<"payments">,
) {
  const contribution = await paymentPeriodContribution(ctx, payment);
  const item = contribution?.find((row) =>
    Array.isArray(row.key) && row.key[0] === "clientPayment",
  );
  if (item) await periodAnalytics.insertIfDoesNotExist(ctx, item);
}

export async function validateBillPeriodPaymentTotal(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
    throw new Error("Bill period totals contain an invalid amount");
  }
  const approved = await periodAnalytics.sum(ctx, {
    namespace: bill.tenantId,
    bounds: { eq: ["billPayment", bill._id] },
  });
  if (!Number.isSafeInteger(approved) || approved < 0 || approved > bill.total) {
    throw new Error("Bill period totals contain approved payments above the bill total");
  }
}

export async function validateBillPeriodPaymentsForAnalytics(
  ctx: MutationCtx,
  bill: Doc<"bills">,
) {
  const client = await ctx.db.get(bill.clientId);
  if (!client || client.tenantId !== bill.tenantId) {
    throw new Error("Bill period totals contain an inconsistent client relationship");
  }
  await validateBillPeriodPaymentTotal(ctx, bill);
}

export async function queryTenantPeriodAnalytics(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  periods: readonly { year: number; month: number }[],
) {
  const currencies = ["USD", "LBP"] as const;
  const billStatuses = ["open", "partial", "paid"] as const;
  const billQueries = periods.flatMap(({ year, month }) =>
    currencies.flatMap((currency) => billStatuses.map((status) => ({
      namespace: tenantId,
      bounds: { eq: ["bill", year, month, currency, status] as PeriodAnalyticsKey },
    }))),
  );
  const paymentQueries = periods.flatMap(({ year, month }) =>
    currencies.flatMap((currency) => (["cash", "transfer"] as const).map((method) => ({
      namespace: tenantId,
      bounds: { eq: ["payment", year, month, currency, method] as PeriodAnalyticsKey },
    }))),
  );
  const [billSums, billCounts, paymentSums] = await Promise.all([
    periodAnalytics.sumBatch(ctx, billQueries),
    periodAnalytics.countBatch(ctx, billQueries),
    periodAnalytics.sumBatch(ctx, paymentQueries),
  ]);
  return { currencies, billSums, billCounts, paymentSums };
}

/** Exact Bills/Overview period totals without scanning the tenant's bill rows. */
export async function queryTenantBillPeriodTotals(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
) {
  const currencies = ["USD", "LBP"] as const;
  const statuses = ["open", "partial", "paid"] as const;
  const bounds = currencies.flatMap((currency) => statuses.map((status) => ({
    namespace: tenantId,
    bounds: { eq: ["bill", year, month, currency, status] as PeriodAnalyticsKey },
  })));
  const [sums, counts] = await Promise.all([
    periodAnalytics.sumBatch(ctx, bounds),
    periodAnalytics.countBatch(ctx, bounds),
  ]);

  const totals = currencies.flatMap((currency, currencyIndex) => {
    const offset = currencyIndex * statuses.length;
    const currencySums = statuses.map((_, statusIndex) => sums[offset + statusIndex] ?? 0);
    const currencyCounts = statuses.map((_, statusIndex) => counts[offset + statusIndex] ?? 0);
    const total = currencySums.reduce((sum, amount) => sum + amount, 0);
    const count = currencyCounts.reduce((sum, amount) => sum + amount, 0);
    const open = currencySums[0]!;
    const paid = currencySums[2]!;
    if ([...currencySums, ...currencyCounts, total, count].some((value) =>
      !Number.isSafeInteger(value) || value < 0,
    )) {
      throw new Error("Period bill aggregate is inconsistent; review is required");
    }
    return count > 0 ? [{ currency, total, open, paid, count }] : [];
  });
  return {
    available: true as const,
    totals: totals.sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/** Exact count of open and partially paid bills for the mobile collect feed. */
export async function countTenantCollectableBillRecords(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  year: number,
  month: number,
): Promise<number> {
  const bounds = (["USD", "LBP"] as const).flatMap((currency) =>
    (["open", "partial"] as const).map((status) => ({
      namespace: tenantId,
      bounds: {
        eq: ["bill", year, month, currency, status] as PeriodAnalyticsKey,
      },
    })),
  );
  const counts = await periodAnalytics.countBatch(ctx, bounds);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error("Collectable bill count exceeds the safe integer range");
  }
  return total;
}

const MAX_BILL_PERIOD_DIRECTORY_MONTHS = 2_400;
const BILL_PERIOD_DIRECTORY_COUNT_BATCH_SIZE = 250;

/** Exact period counts without scanning bill documents. Voided bills are included. */
export async function queryTenantBillPeriodDirectory(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
) {
  const bounds = {
    lower: { key: ["billDirectory", 1900, 1] as PeriodAnalyticsKey, inclusive: true },
    upper: { key: ["billDirectory", 9999, 12] as PeriodAnalyticsKey, inclusive: true },
  };
  const [first, last] = await Promise.all([
    periodAnalytics.min(ctx, { namespace: tenantId, bounds }),
    periodAnalytics.max(ctx, { namespace: tenantId, bounds }),
  ]);
  if (!first || !last) return { available: true as const, periods: [] };
  if (!isBillDirectoryKey(first.key) || !isBillDirectoryKey(last.key)) {
    throw new Error("Bill period directory aggregate contains an invalid key");
  }
  const [firstYear, firstMonth] = [first.key[1], first.key[2]];
  const [lastYear, lastMonth] = [last.key[1], last.key[2]];
  if ([firstYear, lastYear].some((year) => !Number.isInteger(year) || year < 1900 || year > 9999) ||
    [firstMonth, lastMonth].some((month) => !Number.isInteger(month) || month < 1 || month > 12)) {
    throw new Error("Bill period directory aggregate contains an invalid period");
  }
  const firstOrdinal = firstYear * 12 + firstMonth - 1;
  const lastOrdinal = lastYear * 12 + lastMonth - 1;
  const monthCount = lastOrdinal - firstOrdinal + 1;
  if (monthCount < 1) throw new Error("Bill period directory aggregate is out of order");
  if (monthCount > MAX_BILL_PERIOD_DIRECTORY_MONTHS) {
    return { available: false as const, periods: [] };
  }

  const periods: Array<{ year: number; month: number }> = Array.from(
    { length: monthCount },
    (_, index) => {
      const ordinal = lastOrdinal - index;
      return { year: Math.floor(ordinal / 12), month: ordinal % 12 + 1 };
    },
  );
  const result: Array<{ year: number; month: number; count: number }> = [];
  for (let offset = 0; offset < periods.length; offset += BILL_PERIOD_DIRECTORY_COUNT_BATCH_SIZE) {
    const batch = periods.slice(offset, offset + BILL_PERIOD_DIRECTORY_COUNT_BATCH_SIZE);
    const counts = await periodAnalytics.countBatch(ctx, batch.map(({ year, month }) => ({
      namespace: tenantId,
      bounds: { eq: ["billDirectory", year, month] as PeriodAnalyticsKey },
    })));
    for (const [index, count] of counts.entries()) {
      if (!Number.isSafeInteger(count) || count < 0) {
        throw new Error("Bill period directory aggregate contains an invalid count");
      }
      if (count > 0) result.push({ ...batch[index]!, count });
    }
  }
  return { available: true as const, periods: result };
}

/** Exact outstanding source totals for a bounded client batch, grouped by bill currency. */
export async function queryClientBalanceRollups(
  ctx: Parameters<typeof periodAnalytics.sumBatch>[0],
  tenantId: Id<"tenants">,
  clientIds: readonly Id<"clients">[],
) {
  const currencies = ["USD", "LBP"] as const;
  const queries = clientIds.flatMap((clientId) => currencies.flatMap((currency) => [
    { namespace: tenantId, bounds: { eq: ["clientBill", clientId, currency] as PeriodAnalyticsKey } },
    { namespace: tenantId, bounds: { eq: ["clientPayment", clientId, currency] as PeriodAnalyticsKey } },
  ]));
  const sums = await periodAnalytics.sumBatch(ctx, queries);
  return clientIds.map((clientId, clientIndex) => {
    const rows = currencies.map((currency, currencyIndex) => {
      const index = clientIndex * currencies.length * 2 + currencyIndex * 2;
      const billed = sums[index] ?? 0;
      const paid = sums[index + 1] ?? 0;
      const outstanding = billed - paid;
      if (!Number.isSafeInteger(billed) || billed < 0 ||
        !Number.isSafeInteger(paid) || paid < 0 ||
        !Number.isSafeInteger(outstanding) || outstanding < 0) {
        throw new Error("Client balance aggregate is inconsistent; review is required");
      }
      return { currency, amount: outstanding };
    });
    return { clientId, byCurrency: rows.filter((row) => row.amount > 0) };
  });
}

/** Exact outstanding source totals for one client, grouped by historical bill currency. */
export async function queryClientBalanceRollup(
  ctx: Parameters<typeof periodAnalytics.sumBatch>[0],
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
) {
  return (await queryClientBalanceRollups(ctx, tenantId, [clientId]))[0].byCurrency;
}

const OVERDUE_DAY_MS = 86_400_000;

/** Exact overdue counts/sums use due-date ranges; wall-clock bucket changes need no writes. */
export async function queryTenantOverdueRollup(
  ctx: Parameters<typeof periodAnalytics.sumBatch>[0],
  tenantId: Id<"tenants">,
  now: number,
) {
  const ranges = [
    { bucket: "d7" as const, lower: now - 8 * OVERDUE_DAY_MS, lowerInclusive: false, upper: now, upperInclusive: false },
    { bucket: "d30" as const, lower: now - 31 * OVERDUE_DAY_MS, lowerInclusive: false, upper: now - 8 * OVERDUE_DAY_MS, upperInclusive: true },
    { bucket: "d60" as const, lower: now - 61 * OVERDUE_DAY_MS, lowerInclusive: false, upper: now - 31 * OVERDUE_DAY_MS, upperInclusive: true },
    { bucket: "d60p" as const, upper: now - 61 * OVERDUE_DAY_MS, upperInclusive: true },
  ];
  const currencies = ["USD", "LBP"] as const;
  const bounds = currencies.flatMap((currency) => ranges.map((range) => ({
    namespace: tenantId,
    bounds: {
      ...(range.lower === undefined ? {} : {
        lower: {
          key: ["overdue", currency, range.lower] as PeriodAnalyticsKey,
          inclusive: range.lowerInclusive,
        },
      }),
      ...(range.lower === undefined ? {
        lower: {
          key: ["overdue", currency] as PeriodAnalyticsKey,
          inclusive: true,
        },
      } : {}),
      upper: {
        key: ["overdue", currency, range.upper] as PeriodAnalyticsKey,
        inclusive: range.upperInclusive,
      },
    },
  })));
  const [counts, sums] = await Promise.all([
    periodAnalytics.countBatch(ctx, bounds),
    periodAnalytics.sumBatch(ctx, bounds),
  ]);
  return currencies.map((currency, currencyIndex) => {
    const buckets = ranges.map((range, bucketIndex) => {
      const index = currencyIndex * ranges.length + bucketIndex;
      const count = counts[index] ?? 0;
      const amount = sums[index] ?? 0;
      if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(amount) || amount < 0) {
        throw new Error("Overdue aggregate is inconsistent; review is required");
      }
      return { bucket: range.bucket, count, amount };
    }).filter((bucket) => bucket.count > 0);
    const count = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    if (!Number.isSafeInteger(count)) {
      throw new Error("Overdue aggregate count exceeds the safe integer range");
    }
    return {
      currency,
      count,
      amount: requireSafeAggregateTotal(buckets.map((bucket) => bucket.amount)),
      buckets,
    };
  }).filter((currency) => currency.count > 0);
}

function requireSafeAggregateTotal(values: number[]) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new Error("Overdue aggregate exceeds safe integer cents");
  }
  return total;
}

export const paymentTotalsTrigger = paymentsByCurrencyAndStatus.idempotentTrigger();

/** Remove financial rollup entries while the internal full-data purge deletes
 * source rows without normal triggers. Source-table deletion order is
 * payments → bills → expenses, so each entry can be cleared while its source
 * document (and, for payments, bill period) is still available. */
export async function removeFinancialAggregatesForPurge(
  ctx: MutationCtx,
  table: "payments" | "bills" | "expenses",
  rowId: string,
) {
  if (table === "payments") {
    const id = ctx.db.normalizeId("payments", rowId);
    const payment = id ? await ctx.db.get(id) : null;
    if (!payment) return;
    await paymentsByCurrencyAndStatus.deleteIfExists(ctx, payment);
    const bill = await ctx.db.get(payment.billId);
    if (!bill) return;
    const keys: PeriodAnalyticsKey[] = [
      ["payment", bill.year, bill.month, payment.currency, payment.method],
      ["billPayment", bill._id],
      ["clientPayment", payment.clientId, payment.currency],
    ];
    for (const key of keys) {
      await periodAnalytics.deleteIfExists(ctx, {
        namespace: payment.tenantId,
        key,
        id: payment._id,
      });
    }
    return;
  }

  if (table === "bills") {
    const id = ctx.db.normalizeId("bills", rowId);
    const bill = id ? await ctx.db.get(id) : null;
    if (!bill) return;
    const keys = [
      billPeriodKey(bill),
      billDirectoryKey(bill),
      clientBillKey(bill),
      overdueBillKey(bill),
    ];
    for (const key of keys) {
      if (key) {
        await periodAnalytics.deleteIfExists(ctx, {
          namespace: bill.tenantId,
          key,
          id: bill._id,
        });
      }
    }
    return;
  }

  const id = ctx.db.normalizeId("expenses", rowId);
  const expense = id ? await ctx.db.get(id) : null;
  if (!expense) return;
  for (const key of expenseAnalyticsKeys(expense)) {
    await periodAnalytics.deleteIfExists(ctx, {
      namespace: expense.tenantId,
      key,
      id: expense._id,
    });
  }
}

export async function indexPaymentForBackfill(
  ctx: Parameters<typeof paymentsByCurrencyAndStatus.insertIfDoesNotExist>[0],
  payment: Doc<"payments">,
) {
  if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
    throw new Error("Collection totals contain an invalid amount; review is required");
  }
  await paymentsByCurrencyAndStatus.insertIfDoesNotExist(ctx, payment);
}

export async function sumTenantPaymentsByCurrencyAndStatus(
  ctx: Parameters<typeof paymentsByCurrencyAndStatus.sumBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await paymentsByCurrencyAndStatus.sumBatch(ctx, [
    { namespace: tenantId, bounds: { eq: ["USD", "pending"] } },
    { namespace: tenantId, bounds: { eq: ["USD", "approved"] } },
    { namespace: tenantId, bounds: { eq: ["LBP", "pending"] } },
    { namespace: tenantId, bounds: { eq: ["LBP", "approved"] } },
  ]);
}

export async function countTenantPaymentsByCurrencyAndStatus(
  ctx: Parameters<typeof paymentsByCurrencyAndStatus.countBatch>[0],
  tenantId: Id<"tenants">,
) {
  return await paymentsByCurrencyAndStatus.countBatch(ctx, [
    { namespace: tenantId, bounds: { eq: ["USD", "pending"] } },
    { namespace: tenantId, bounds: { eq: ["USD", "approved"] } },
    { namespace: tenantId, bounds: { eq: ["USD", "rejected"] } },
    { namespace: tenantId, bounds: { eq: ["LBP", "pending"] } },
    { namespace: tenantId, bounds: { eq: ["LBP", "approved"] } },
    { namespace: tenantId, bounds: { eq: ["LBP", "rejected"] } },
  ]);
}

export const isValidPaymentTotal = (value: number) =>
  Number.isSafeInteger(value) && value >= 0;
