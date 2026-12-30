import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { canManageSettings, requireTenantId } from "./roles";
import { audit } from "./events";
import { queryClientBalanceRollup, queryClientBalanceRollups } from "./financialAggregates";
import { clientBalanceRollupReady } from "./overviewRollups";

type BalanceBill = {
  _id: string;
  tenantId: string;
  status: string;
  total: number;
};

export type BalanceClient = { _id: string; tenantId: string };
export type TenantBalanceBill = BalanceBill & { clientId: string };
export type TenantBalancePayment = BalancePayment & { clientId: string };
export type CurrencyBalanceBill = TenantBalanceBill & { currency: string };
export type CurrencyBalancePayment = TenantBalancePayment & { currency: string };

type BalancePayment = {
  tenantId: string;
  billId: string;
  status: string;
  amount: number;
};

/** Derive outstanding cents from authoritative bills and approved payments. */
export function calculateClientBalance(
  tenantId: string,
  bills: readonly BalanceBill[],
  payments: readonly BalancePayment[],
): number {
  const dueByBill = new Map<string, number>();
  for (const bill of bills) {
    if (bill.tenantId !== tenantId || bill.status === "void") continue;
    if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
      throw new Error("Cannot calculate balance: a bill total is not non-negative safe integer cents");
    }
    dueByBill.set(bill._id, bill.total);
  }

  for (const payment of payments) {
    if (
      payment.tenantId !== tenantId ||
      payment.status !== "approved" ||
      !dueByBill.has(payment.billId)
    ) continue;
    if (!Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
      throw new Error("Cannot calculate balance: an approved payment is not positive safe integer cents");
    }
    dueByBill.set(
      payment.billId,
      Math.max(0, (dueByBill.get(payment.billId) ?? 0) - payment.amount),
    );
  }

  return requireSafeBalance([...dueByBill.values()].reduce((sum, due) => sum + due, 0));
}

/** Calculate one canonical tenant-wide outstanding total from bill/payment
 * history. Callers should provide already bounded or fully collected source
 * rows; this helper performs no database reads. */
export function calculateTenantOutstanding(
  tenantId: string,
  clients: readonly BalanceClient[],
  bills: readonly TenantBalanceBill[],
  payments: readonly TenantBalancePayment[],
): number {
  const tenantClients = clients.filter((client) => client.tenantId === tenantId);
  const clientIds = new Set(tenantClients.map((client) => client._id));
  const billsByClient = new Map<string, TenantBalanceBill[]>();
  const paymentsByClient = new Map<string, TenantBalancePayment[]>();

  for (const bill of bills) {
    if (bill.tenantId !== tenantId || !clientIds.has(bill.clientId)) continue;
    const rows = billsByClient.get(bill.clientId) ?? [];
    rows.push(bill);
    billsByClient.set(bill.clientId, rows);
  }
  for (const payment of payments) {
    if (payment.tenantId !== tenantId || !clientIds.has(payment.clientId)) continue;
    const rows = paymentsByClient.get(payment.clientId) ?? [];
    rows.push(payment);
    paymentsByClient.set(payment.clientId, rows);
  }

  return requireSafeBalance(tenantClients.reduce((sum, client) => {
    const balance = calculateClientBalance(
      tenantId,
      billsByClient.get(client._id) ?? [],
      paymentsByClient.get(client._id) ?? [],
    );
    return requireSafeBalance(sum + balance);
  }, 0));
}

/** Canonical outstanding balances grouped by the bill's original currency.
 * Approved payments reduce the ledger balance; pending collections remain
 * reservations and do not count as received or reduce this balance.
 */
export function calculateTenantOutstandingByCurrency(
  tenantId: string,
  clients: readonly BalanceClient[],
  bills: readonly CurrencyBalanceBill[],
  payments: readonly CurrencyBalancePayment[],
): { currency: string; amount: number }[] {
  const byCurrency = new Map<string, number>();
  for (const bill of calculateTenantOutstandingByBill(tenantId, clients, bills, payments)) {
    byCurrency.set(bill.currency, requireSafeBalance((byCurrency.get(bill.currency) ?? 0) + bill.amount));
  }
  return [...byCurrency].map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

export function calculateTenantOutstandingByBill(
  tenantId: string,
  clients: readonly BalanceClient[],
  bills: readonly CurrencyBalanceBill[],
  payments: readonly CurrencyBalancePayment[],
): { billId: string; currency: string; amount: number }[] {
  const clientIds = new Set(
    clients.filter((client) => client.tenantId === tenantId).map((client) => client._id),
  );
  const dueByBill = new Map<string, {
    clientId: string;
    currency: string;
    due: number;
  }>();
  for (const bill of bills) {
    if (bill.tenantId !== tenantId || !clientIds.has(bill.clientId) || bill.status === "void") continue;
    if (!Number.isSafeInteger(bill.total) || bill.total < 0 || !bill.currency) {
      throw new Error("Cannot calculate balance: bill amount or currency is invalid");
    }
    dueByBill.set(bill._id, { clientId: bill.clientId, currency: bill.currency, due: bill.total });
  }
  for (const payment of payments) {
    if (payment.tenantId !== tenantId || payment.status !== "approved") continue;
    const bill = dueByBill.get(payment.billId);
    if (!bill) continue;
    if (
      payment.clientId !== bill.clientId || payment.currency !== bill.currency ||
      !Number.isSafeInteger(payment.amount) || payment.amount <= 0
    ) {
      throw new Error("Cannot calculate balance: approved payment is inconsistent with its bill");
    }
    bill.due = Math.max(0, bill.due - payment.amount);
  }
  return [...dueByBill].map(([billId, { currency, due }]) => ({ billId, currency, amount: due }));
}

// A page balances usable review throughput with the per-client history reads.
const RECONCILIATION_PAGE_SIZE = 25;
const MAX_RECONCILIATION_BATCH_SIZE = 1;
export const MAX_BALANCE_HISTORY_DOCUMENTS = 8_000;

export type BalanceHistoryReadBudget = { remaining: number };

type BalanceDatabase = Pick<QueryCtx["db"], "query">;

async function loadBalanceHistory(
  db: BalanceDatabase,
  clientId: Id<"clients">,
  maxDocuments = MAX_BALANCE_HISTORY_DOCUMENTS,
) {
  if (!Number.isInteger(maxDocuments) || maxDocuments < 0 || maxDocuments > MAX_BALANCE_HISTORY_DOCUMENTS) {
    throw new Error("Invalid client balance history read budget");
  }
  const bills = await db.query("bills").withIndex("by_client_period", (q) =>
    q.eq("clientId", clientId),
  ).take(maxDocuments + 1);
  if (bills.length > maxDocuments) {
    throw new Error("Client history exceeds the safe reconciliation limit; use a reviewed aggregate process");
  }
  const payments = await db.query("payments").withIndex("by_client", (q) =>
    q.eq("clientId", clientId),
  ).take(maxDocuments - bills.length + 1);
  if (bills.length + payments.length > maxDocuments) {
    throw new Error("Client history exceeds the safe reconciliation limit; use a reviewed aggregate process");
  }
  return { bills, payments, documentsRead: bills.length + payments.length };
}

/** Read the canonical balance for a tenant-owned client without using its cache. */
export async function getAuthoritativeClientBalance(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  budget?: BalanceHistoryReadBudget,
): Promise<number> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }
  if (await clientBalanceRollupReady(ctx)) {
    const breakdown = await queryClientBalanceRollup(ctx, tenantId, clientId);
    return requireSafeBalance(breakdown.reduce((sum, row) => sum + row.amount, 0));
  }
  const { bills, payments } = await loadAuthorizedBalanceHistory(ctx, tenantId, clientId, budget);
  return calculateClientBalance(tenantId, bills, payments);
}

/** Outstanding bill amounts grouped by their historical currency for display. */
export async function getAuthoritativeClientBalanceBreakdown(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  budget?: BalanceHistoryReadBudget,
  rollupReady?: boolean,
): Promise<{ currency: string; amount: number }[]> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }
  if (rollupReady ?? (await clientBalanceRollupReady(ctx))) {
    return await queryClientBalanceRollup(ctx, tenantId, clientId);
  }
  const { bills, payments } = await loadAuthorizedBalanceHistory(ctx, tenantId, clientId, budget);
  return calculateClientBalanceBreakdown(tenantId, bills, payments);
}

/** Read canonical balances for a bounded, tenant-owned client batch. */
export async function getAuthoritativeClientBalanceBreakdowns(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  clientIds: readonly Id<"clients">[],
  budget: BalanceHistoryReadBudget,
): Promise<Map<Id<"clients">, { currency: string; amount: number }[]>> {
  if (clientIds.length > 1_000) {
    throw new Error("Client balance sort exceeds the safe 1,000-client limit");
  }
  if (new Set(clientIds).size !== clientIds.length) {
    throw new Error("Duplicate client IDs are not allowed");
  }
  if (clientIds.length === 0) return new Map();
  const clients = await Promise.all(clientIds.map((clientId) => ctx.db.get(clientId)));
  if (clients.some((client) => !client || client.tenantId !== tenantId)) {
    throw new Error("Client not found in this tenant");
  }
  if (await clientBalanceRollupReady(ctx)) {
    const rows = await queryClientBalanceRollups(ctx, tenantId, clientIds);
    return new Map(rows.map((row) => [row.clientId, row.byCurrency]));
  }
  const rows = new Map<Id<"clients">, { currency: string; amount: number }[]>();
  for (const clientId of clientIds) {
    rows.set(clientId, await getAuthoritativeClientBalanceBreakdown(ctx, tenantId, clientId, budget, false));
  }
  return rows;
}

/** Scalar compatibility value and safe per-currency display breakdown. */
export async function getAuthoritativeClientBalanceSummary(
  ctx: QueryCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
): Promise<{ amount: number; byCurrency: { currency: string; amount: number }[] }> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }
  if (await clientBalanceRollupReady(ctx)) {
    const byCurrency = await queryClientBalanceRollup(ctx, tenantId, clientId);
    return {
      amount: requireSafeBalance(byCurrency.reduce((sum, row) => sum + row.amount, 0)),
      byCurrency,
    };
  }
  const { bills, payments } = await loadAuthorizedBalanceHistory(ctx, tenantId, clientId);
  return {
    amount: calculateClientBalance(tenantId, bills, payments),
    byCurrency: calculateClientBalanceBreakdown(tenantId, bills, payments),
  };
}

function calculateClientBalanceBreakdown(
  tenantId: string,
  bills: Awaited<ReturnType<typeof loadBalanceHistory>>["bills"],
  payments: Awaited<ReturnType<typeof loadBalanceHistory>>["payments"],
): { currency: string; amount: number }[] {
  const dueByBill = new Map<string, { currency: string; due: number }>();
  for (const bill of bills) {
    if (bill.tenantId !== tenantId || bill.status === "void") continue;
    if (!Number.isSafeInteger(bill.total) || bill.total < 0) {
      throw new Error("Cannot calculate balance: a bill total is not non-negative safe integer cents");
    }
    dueByBill.set(bill._id, { currency: bill.currency, due: bill.total });
  }
  for (const payment of payments) {
    if (payment.tenantId !== tenantId || payment.status !== "approved") continue;
    const bill = dueByBill.get(payment.billId);
    if (!bill) continue;
    if (payment.currency !== bill.currency || !Number.isSafeInteger(payment.amount) || payment.amount <= 0) {
      throw new Error("Cannot calculate balance: an approved payment is invalid for its bill currency");
    }
    bill.due = Math.max(0, bill.due - payment.amount);
  }
  const totals = new Map<string, number>();
  for (const { currency, due } of dueByBill.values()) {
    const next = (totals.get(currency) ?? 0) + due;
    totals.set(currency, requireSafeBalance(next));
  }
  return [...totals.entries()]
    .filter(([, amount]) => amount > 0)
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency));
}

async function loadAuthorizedBalanceHistory(
  ctx: Pick<QueryCtx, "db">,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  budget?: BalanceHistoryReadBudget,
): Promise<Awaited<ReturnType<typeof loadBalanceHistory>>> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }
  let history: Awaited<ReturnType<typeof loadBalanceHistory>>;
  if (budget) {
    if (budget.remaining <= 0) {
      throw new Error("Client history exceeds the safe reconciliation limit; use a reviewed aggregate process");
    }
    try {
      // Keep one document available for the bounded query's overflow sentinel,
      // so multiple clients share a strict aggregate read ceiling.
      history = await loadBalanceHistory(
        ctx.db,
        clientId,
        Math.max(0, budget.remaining - 1),
      );
      budget.remaining -= history.documentsRead;
    } catch (error) {
      // A failed bounded read may have consumed the entire remaining capacity.
      budget.remaining = 0;
      throw error;
    }
  } else {
    history = await loadBalanceHistory(ctx.db, clientId);
  }
  return history;
}

function requireSafeBalance(balance: number): number {
  if (!Number.isSafeInteger(balance) || balance < 0) {
    throw new Error(
      "Cannot reconcile this balance: source bill/payment amounts are not non-negative safe integer cents",
    );
  }
  return balance;
}

/** Use validated per-currency aggregates for large histories; otherwise retain
 * the exact bounded bill/payment calculation used by existing readers. */
async function calculateReconciliationBalance(
  ctx: QueryCtx | MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  budget?: BalanceHistoryReadBudget,
): Promise<number> {
  if (await clientBalanceRollupReady(ctx)) {
    const byCurrency = await queryClientBalanceRollup(ctx, tenantId, clientId);
    return requireSafeBalance(byCurrency.reduce((sum, row) => sum + row.amount, 0));
  }
  const { bills, payments, documentsRead } = await loadBalanceHistory(
    ctx.db,
    clientId,
    budget?.remaining ?? MAX_BALANCE_HISTORY_DOCUMENTS,
  );
  if (budget) budget.remaining -= documentsRead;
  return requireSafeBalance(calculateClientBalance(tenantId, bills, payments));
}

/**
 * Preview only cached client balances that differ from their bill/payment
 * balance, without writing client records. Candidate pages are bounded by
 * client count and a shared source-history read budget when rollups are not
 * ready; callers advance the cursor when a page contains no mismatches.
 */
export const previewReconciliation = query({
  args: {
    tenantId: v.optional(v.id("tenants")),
    cursor: v.optional(v.string()),
  },
  returns: v.object({
    rows: v.array(v.object({
      clientId: v.id("clients"),
      code: v.string(),
      name: v.string(),
      storedBalanceDue: v.number(),
      authoritativeBalanceDue: v.number(),
      difference: v.number(),
    })),
    continueCursor: v.union(v.string(), v.null()),
    isDone: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx, args.tenantId);
    canManageSettings(user);
    if (!tenantId) throw new Error("Select a tenant before reviewing balances");

    const page = await ctx.db
      .query("clients")
      .withIndex("by_tenant", (q) => q.eq("tenantId", tenantId))
      .paginate({
        cursor: args.cursor ?? null,
        numItems: RECONCILIATION_PAGE_SIZE,
      });

    const budget: BalanceHistoryReadBudget = { remaining: MAX_BALANCE_HISTORY_DOCUMENTS };
    const rows = [];
    for (const client of page.page) {
      const authoritativeBalanceDue = await calculateReconciliationBalance(
        ctx,
        tenantId,
        client._id,
        budget,
      );
      const difference = authoritativeBalanceDue - client.balanceDue;
      if (difference !== 0) {
        rows.push({
          clientId: client._id,
          code: client.code,
          name: client.name,
          storedBalanceDue: client.balanceDue,
          authoritativeBalanceDue,
          difference,
        });
      }
    }

    return {
      rows,
      continueCursor: page.isDone ? null : page.continueCursor,
      isDone: page.isDone,
    };
  },
});

/**
 * Apply a reviewed reconciliation batch. The cached value must still match
 * the preview; source amounts are re-read and recomputed in this mutation.
 * This operation is never scheduled or run automatically.
 */
export const applyReconciliation = mutation({
  args: {
    tenantId: v.optional(v.id("tenants")),
    confirm: v.literal("RECONCILE_REVIEWED_BALANCES"),
    items: v.array(v.object({
      clientId: v.id("clients"),
      expectedStoredBalanceDue: v.number(),
      expectedAuthoritativeBalanceDue: v.number(),
    })),
  },
  returns: v.object({ updated: v.number(), unchanged: v.number() }),
  handler: async (ctx, args) => {
    const { user, tenantId } = await requireTenantId(ctx, args.tenantId);
    canManageSettings(user);
    if (!tenantId) throw new Error("Select a tenant before reconciling balances");
    if (args.items.length !== MAX_RECONCILIATION_BATCH_SIZE) {
      throw new Error("Reconcile exactly one client per reviewed batch");
    }
    let updated = 0;
    let unchanged = 0;
    for (const item of args.items) {
      const client = await ctx.db.get(item.clientId);
      if (!client || client.tenantId !== tenantId) {
        throw new Error("Client not found in the selected tenant");
      }
      if (client.balanceDue !== item.expectedStoredBalanceDue) {
        throw new Error(`Client ${client.code} changed after preview; review the latest preview`);
      }

      const balanceDue = await calculateReconciliationBalance(
        ctx,
        tenantId,
        client._id,
      );
      if (balanceDue !== item.expectedAuthoritativeBalanceDue) {
        throw new Error(`Client ${client.code} bill/payment history changed after preview; review the latest preview`);
      }
      if (balanceDue === client.balanceDue) {
        unchanged++;
        continue;
      }

      await ctx.db.patch(client._id, { balanceDue });
      await audit(ctx, {
        tenantId,
        type: "client.balance_reconciled",
        entity: "clients",
        entityId: client._id,
        clientId: client._id,
        actorId: user._id,
        summary: `Reviewed balance reconciliation for ${client.code}: ${client.balanceDue} → ${balanceDue} cents`,
      });
      updated++;
    }
    return { updated, unchanged };
  },
});

/** Recompute the cached outstanding balance; pending collections are not money received. */
export async function recalculateClientBalance(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
): Promise<number> {
  return recalculateClientBalanceWithBudget(ctx, tenantId, clientId, {
    remaining: MAX_BALANCE_HISTORY_DOCUMENTS,
  });
}

/** Recompute a client's cached balance while consuming a shared caller budget. */
export async function recalculateClientBalanceWithBudget(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  clientId: Id<"clients">,
  budget: BalanceHistoryReadBudget,
): Promise<number> {
  const client = await ctx.db.get(clientId);
  if (!client || client.tenantId !== tenantId) {
    throw new Error("Client not found in this tenant");
  }

  if (await clientBalanceRollupReady(ctx)) {
    const byCurrency = await queryClientBalanceRollup(ctx, tenantId, clientId);
    const balanceDue = requireSafeBalance(
      byCurrency.reduce((sum, row) => sum + row.amount, 0),
    );
    await ctx.db.patch(clientId, { balanceDue });
    return balanceDue;
  }

  const { bills, payments, documentsRead } = await loadBalanceHistory(
    ctx.db,
    clientId,
    budget.remaining,
  );
  budget.remaining -= documentsRead;

  const balanceDue = calculateClientBalance(tenantId, bills, payments);
  await ctx.db.patch(clientId, { balanceDue });
  return balanceDue;
}
