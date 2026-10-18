/**
 * AI Analyst — financial & technical analysis agent for admins.
 *
 * An action runs a tool-calling loop against the tenant-configured Gemini
 * model. The agent can call:
 *   • overview   — tenant snapshot (counts + money KPIs)
 *   • queryData  — validated, read-only, tenant-scoped queries over whitelisted
 *                  resources (src/lib/analyst-query.ts)
 *   • calculate  — safe arithmetic (src/lib/analyst-calculator.ts)
 *
 * Every run (question, answer, tool-call log) is stored in analystRuns so the
 * admin sees a history. There is deliberately NO mutation path here.
 */
import { v } from "convex/values";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  executeQuery,
  parseQuerySpec,
  summarizeQuery,
  type QueryResult,
  type QuerySpec,
} from "../lib/analyst-query";
import { calculate } from "../lib/analyst-calculator";
import { buildSystemPrompt } from "../lib/analyst-semantic";
import {
  computeInsights,
  type Dataset as InsightsDataset,
} from "../lib/analyst-insights";
import { ROLES } from "./schema";
import { assertPasswordReady, assertTenantActive } from "./roles";
import {
  callAi,
  normalizeProvider,
  resolveModel,
  type AgentMessage,
  type AgentPart,
  type ToolDecl,
} from "../lib/ai-providers";
import type { Id } from "./_generated/dataModel";
import { normalizeApprovedOpenAiBaseUrl } from "../lib/security";
import {
  calculateTenantOutstandingByBill,
  calculateTenantOutstandingByCurrency,
} from "./clientBalance";

// 8 rounds starved multi-query questions (insights + several grouped queries
// + calculations) of their final answer round — the loop ended with tool logs
// but no text. 12 leaves room for the answer round; the forced wrap-up below
// guarantees an answer even if the model still burns them all.
const MAX_STEPS = 12;
const MAX_TOOL_LOG = 20;
const MAX_CALLS_PER_ROUND = 6; // parallel tool calls executed per round

function requireAdminRole(role: string | undefined): void {
  if (role !== ROLES.TENANT_ADMIN && role !== ROLES.PLATFORM_ADMIN) {
    throw new Error("Forbidden: the analyst is available to admins only");
  }
}

// ── Read-only tenant data collection ─────────────────────────────────────────

const ANALYST_TABLES = [
  "clients",
  "cabinets",
  "tvCables",
  "switches",
  "readings",
  "bills",
  "payments",
  "expenses",
  "expenseCategories",
  "users",
  "tasks",
  "zoneStaffAssignments",
] as const;

type AnalystTable = (typeof ANALYST_TABLES)[number];
export type AnalystData = Record<AnalystTable, Record<string, unknown>[]>;

/**
 * One page of a table, tenant-scoped. The analyst action calls this in a
 * loop per table: a query return value caps arrays at 8,192 elements, and
 * large tenants (10k+ bills) blew past it — which silently killed runs.
 */
export const collectPage = internalQuery({
  args: {
    tenantId: v.id("tenants"),
    table: v.string(),
    cursor: v.optional(v.string()),
    numItems: v.number(),
  },
  handler: async (ctx, args) => {
    const id = args.tenantId;
    const cursor = args.cursor ?? null;
    const numItems = Math.max(1, Math.min(2000, Math.round(args.numItems)));
    const page = await (async () => {
      switch (args.table) {
        case "clients":
          return ctx.db.query("clients").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "cabinets":
          return ctx.db.query("cabinets").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "tvCables":
          return ctx.db.query("tvCables").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "switches":
          return ctx.db.query("switches").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "readings":
          return ctx.db.query("readings").withIndex("by_tenant_period", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "bills":
          return ctx.db.query("bills").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "payments":
          return ctx.db.query("payments").withIndex("by_tenant_status", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "expenses":
          return ctx.db.query("expenses").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "expenseCategories":
          return ctx.db.query("expenseCategories").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "tasks":
          return ctx.db.query("tasks").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "zoneStaffAssignments":
          return ctx.db.query("zoneStaffAssignments").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        case "users":
          return ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", id)).paginate({ cursor, numItems });
        default:
          throw new Error(`Unknown analyst table: ${args.table}`);
      }
    })();
    return {
      docs: page.page as unknown as Record<string, unknown>[],
      isDone: page.isDone,
      continueCursor: page.continueCursor,
    };
  },
});

// ── Lookups (resolve ids → labels in results) ────────────────────────────────

function buildLookups(data: Record<AnalystTable, Record<string, unknown>[]>) {
  const map = (rows: Record<string, unknown>[], labelOf: (r: Record<string, unknown>, index: number) => string) => {
    const m = new Map<string, string>();
    for (const [index, r] of rows.entries()) {
      if (typeof r._id === "string") m.set(r._id, labelOf(r, index));
    }
    return m;
  };
  return {
    users: map(data.users, (u, index) => `${String(u.role ?? "staff")} ${index + 1}`),
    clients: map(data.clients, (c) => String(c.code ?? "client")),
    cabinets: map(data.cabinets, (c) => String(c.code ?? "cabinet")),
    switches: map(data.switches, (s) => String(s.code ?? "—")),
    bills: map(data.bills, (b) => `${b.year}-${String(b.month).padStart(2, "0")}#${b.number ?? ""}`),
    expenseCategories: map(data.expenseCategories, (c) => String(c.name ?? "—")),
  } as Record<string, Map<string, string>>;
}

// ── Overview tool ────────────────────────────────────────────────────────────

function requiredString(row: Record<string, unknown>, field: string): string {
  const value = row[field];
  if (typeof value !== "string") throw new Error(`Invalid financial source field: ${field}`);
  return value;
}

function requiredNumber(row: Record<string, unknown>, field: string): number {
  const value = row[field];
  if (typeof value !== "number") throw new Error(`Invalid financial source field: ${field}`);
  return value;
}

export function buildOverview(
  data: AnalystData,
  settings: Record<string, unknown>,
  now: number,
  tenantId: string,
) {
  const nonVoid = data.bills.filter((b) => b.status !== "void");
  const thisPeriod = { year: new Date(now).getFullYear(), month: new Date(now).getMonth() + 1 };
  const sumByCurrency = (rows: Record<string, unknown>[], amountField: string) => {
    const totals = new Map<string, number>();
    for (const row of rows) {
      const currency = requiredString(row, "currency");
      const amount = requiredNumber(row, amountField);
      if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new Error(`Invalid financial source amount: ${amountField}`);
      }
      const total = (totals.get(currency) ?? 0) + amount;
      if (!Number.isSafeInteger(total)) throw new Error(`Financial total exceeds safe integer cents: ${currency}`);
      totals.set(currency, total);
    }
    return [...totals].map(([currency, amount]) => ({ currency, amount }))
      .sort((a, b) => a.currency.localeCompare(b.currency));
  };

  const approved = data.payments.filter((p) => p.status === "approved");
  const pending = data.payments.filter((p) => p.status === "pending");
  const billsById = new Map<string, Record<string, unknown>>();
  for (const bill of data.bills) {
    if (typeof bill._id === "string") billsById.set(bill._id, bill);
  }
  const monthBills = nonVoid.filter(
    (b) => b.year === thisPeriod.year && b.month === thisPeriod.month,
  );
  const monthPayments = approved.filter((p) => {
    const b = typeof p.billId === "string" ? billsById.get(p.billId) : undefined;
    return b && b.year === thisPeriod.year && b.month === thisPeriod.month;
  });
  const monthExpenses = data.expenses.filter((e) => {
    const d = String(e.date ?? "");
    return d.startsWith(`${thisPeriod.year}-${String(thisPeriod.month).padStart(2, "0")}`);
  });
  const clients = data.clients.map((client) => ({
    _id: requiredString(client, "_id"),
    tenantId: requiredString(client, "tenantId"),
  }));
  const bills = data.bills.map((bill) => ({
    _id: requiredString(bill, "_id"),
    clientId: requiredString(bill, "clientId"),
    tenantId: requiredString(bill, "tenantId"),
    status: requiredString(bill, "status"),
    total: requiredNumber(bill, "total"),
    currency: requiredString(bill, "currency"),
    year: bill.year,
    month: bill.month,
    dueDate: bill.dueDate,
  }));
  const payments = data.payments.map((payment) => ({
    clientId: requiredString(payment, "clientId"),
    billId: requiredString(payment, "billId"),
    tenantId: requiredString(payment, "tenantId"),
    status: requiredString(payment, "status"),
    amount: requiredNumber(payment, "amount"),
    currency: requiredString(payment, "currency"),
  }));
  const billById = new Map(bills.map((bill) => [bill._id, bill]));
  for (const payment of payments) {
    if (payment.status !== "approved" && payment.status !== "pending") continue;
    const bill = billById.get(payment.billId);
    if (
      !bill || bill.status === "void" || bill.tenantId !== payment.tenantId ||
      bill.clientId !== payment.clientId || bill.currency !== payment.currency
    ) {
      throw new Error("Invalid financial source: payment is inconsistent with its bill");
    }
  }
  const outstandingByCurrency = calculateTenantOutstandingByCurrency(
    tenantId,
    clients,
    bills,
    payments,
  );
  const overdueBills = bills.filter((bill) => typeof bill.dueDate === "number" && bill.dueDate < now && bill.status !== "void");
  const overdueByBill = calculateTenantOutstandingByBill(tenantId, clients, overdueBills, payments)
    .filter((bill) => bill.amount > 0);
  const overdueByCurrency = new Map<string, number>();
  for (const bill of overdueByBill) {
    const total = (overdueByCurrency.get(bill.currency) ?? 0) + bill.amount;
    if (!Number.isSafeInteger(total)) throw new Error(`Overdue total exceeds safe integer cents: ${bill.currency}`);
    overdueByCurrency.set(bill.currency, total);
  }

  return {
    tenant: {
      name: settings.name,
      currency: settings.currency,
      zones: settings.zones ?? [],
      stationStatus: settings.stationStatus,
      vatEnabled: settings.vatEnabled ?? false,
      vatRatePercent: settings.vatRatePercent ?? 0,
      kwhRate: settings.kwhRate ?? null,
      switchFixedCost: settings.switchFixedCost ?? null,
      usdToLbpRate: settings.usdToLbpRate ?? null,
      defaultCablePrice: settings.defaultCablePrice ?? null,
    },
    counts: {
      clients: data.clients.length,
      activeClients: data.clients.filter((c) => c.status === "active").length,
      suspendedClients: data.clients.filter((c) => c.status === "suspended").length,
      waivedClients: data.clients.filter((c) => c.waived === true).length,
      cabinets: data.cabinets.length,
      electricityCabinets: data.cabinets.filter((c) => c.kind === "electricity").length,
      tvCabinets: data.cabinets.filter((c) => c.kind === "tv").length,
      offlineCabinets: data.cabinets.filter((c) => c.status === "offline").length,
      maintenanceCabinets: data.cabinets.filter((c) => c.status === "maintenance").length,
      tvCables: data.tvCables.length,
      activeCables: data.tvCables.filter((c) => c.status === "active").length,
      switches: data.switches.length,
      activeSwitches: data.switches.filter((s) => s.status === "active").length,
      consumptionSwitches: data.switches.filter((s) => s.billingMode === "consumption").length,
      openTasks: data.tasks.filter((t) => t.status !== "done").length,
    },
    money: {
      billedAllTimeByCurrency: sumByCurrency(nonVoid, "total"),
      billedThisMonthByCurrency: sumByCurrency(monthBills, "total"),
      collectedAllTimeByCurrency: sumByCurrency(approved, "amount"),
      pendingApprovalByCurrency: sumByCurrency(pending, "amount"),
      pendingCount: pending.length,
      collectedThisMonthByCurrency: sumByCurrency(monthPayments, "amount"),
      outstandingByCurrency,
      overdueCount: overdueByBill.length,
      overdueByCurrency: [...overdueByCurrency].map(([currency, amount]) => ({ currency, amount }))
        .sort((a, b) => a.currency.localeCompare(b.currency)),
      expensesAllTimeByCurrency: sumByCurrency(data.expenses, "amount"),
      expensesThisMonthByCurrency: sumByCurrency(monthExpenses, "amount"),
    },
    usage: {
      kwhThisMonth: data.readings
        .filter((r) => r.year === thisPeriod.year && r.month === thisPeriod.month)
        .reduce((a, r) => a + (typeof r.kwh === "number" ? (r.kwh as number) : 0), 0),
      readingsThisMonth: data.readings.filter((r) => r.year === thisPeriod.year && r.month === thisPeriod.month).length,
      aiReadings: data.readings.filter((r) => r.via === "ai").length,
    },
    period: thisPeriod,
  };
}

// ── Tool dispatch ────────────────────────────────────────────────────────────

interface ToolContext {
  data: AnalystData;
  tenantId: string;
  lookups: Record<string, Map<string, string>>;
  settings: Record<string, unknown>;
  now: number;
}

function runTool(tool: string, args: unknown, tctx: ToolContext): { result: unknown; summary: string } {
  if (tool === "overview") {
    return { result: buildOverview(tctx.data, tctx.settings, tctx.now, tctx.tenantId), summary: "tenant overview snapshot" };
  }
  if (tool === "insights") {
    const dataset = tctx.data as unknown as InsightsDataset;
    // Insights need identity links to aggregate by staff, but provider-facing
    // output does not need employee names or cabinet street addresses.
    const privacySafeDataset = {
      ...dataset,
      users: dataset.users.map((u, index) => ({
        ...u,
        name: `${String(u.role ?? "staff")} ${index + 1}`,
        phone: undefined,
      })),
      cabinets: dataset.cabinets.map((cabinet) => ({
        ...cabinet,
        name: cabinet.code ?? "Cabinet",
        location: undefined,
      })),
    };
    const insights = computeInsights(
      { ...privacySafeDataset, settings: tctx.settings },
      tctx.now,
    ).map((insight) => ({
      domain: insight.domain,
      title: insight.title,
      detail: insight.detail,
      severity: insight.severity,
      implication: insight.implication,
      action: insight.action,
    }));
    const counts = {
      critical: insights.filter((i) => i.severity === "critical").length,
      warning: insights.filter((i) => i.severity === "warning").length,
      info: insights.filter((i) => i.severity === "info").length,
    };
    return {
      result: { counts, insights },
      summary: `health report: ${counts.critical} critical, ${counts.warning} warning, ${counts.info} info`,
    };
  }
  if (tool === "queryData") {
    const parsed = parseQuerySpec(args);
    if (!parsed.ok) {
      const result: QueryResult = { ok: false, error: parsed.error };
      return { result, summary: `query failed: ${parsed.error}` };
    }
    const spec: QuerySpec = parsed.spec;
    const rowsFor = tctx.data[spec.resource] ?? [];
    const result: QueryResult = executeQuery(spec, rowsFor, tctx.lookups);
    if (!result.ok) return { result, summary: `query failed: ${result.error}` };
    return { result, summary: summarizeQuery(spec, result) };
  }
  if (tool === "calculate") {
    const expression =
      typeof args === "object" && args !== null && "expression" in args &&
      typeof args.expression === "string"
        ? args.expression
        : "";
    const r = calculate(expression);
    return {
      result: r,
      summary: r.ok ? `${expression} = ${r.value}` : `calculate failed: ${r.error}`,
    };
  }
  return { result: { ok: false, error: `Unknown tool "${tool}"` }, summary: `unknown tool ${tool}` };
}

/**
 * True when the SAME user already has a run that started within maxAgeMs and
 * is still answering. Duplicate-submit guard only — deliberately per-user so
 * concurrent analyses by different admins of one tenant never block each
 * other. Tenant-wide caps, if introduced, belong here as a separate check.
 */
export const hasActiveRunForUser = internalQuery({
  args: { tenantId: v.id("tenants"), userId: v.id("users"), maxAgeMs: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("analystRuns")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(8);
    const cutoff = Date.now() - args.maxAgeMs;
    return rows.some(
      (r) => r.status === "answering" && r.startedBy === args.userId && r.createdAt >= cutoff,
    );
  },
});

/** Resolve the caller inside a query context (actions have no db handle). */
export const viewer = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const u = await ctx.db.get(args.userId);
    if (!u) return null;
    return { role: u.role, tenantId: u.tenantId ?? null, mustChangePassword: u.mustChangePassword ?? false };
  },
});

/** Does this tenant already have a run that started within maxAgeMs and is still answering? */
export const activeRunForTenant = internalQuery({
  args: { tenantId: v.id("tenants"), maxAgeMs: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("analystRuns")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", args.tenantId))
      .order("desc")
      .take(5);
    const cutoff = Date.now() - args.maxAgeMs;
    return rows.some((r) => r.status === "answering" && r.createdAt >= cutoff);
  },
});

/** Settings + tenant name for the prompt (actions have no db handle). */
export const runContext = internalQuery({
  args: { tenantId: v.id("tenants") },
  handler: async (ctx, args) => {
    const settingsRow = await ctx.db
      .query("settings")
      .withIndex("by_tenant", (q) => q.eq("tenantId", args.tenantId))
      .unique();
    const tenant = await ctx.db.get(args.tenantId);
    return {
      settings: (settingsRow ?? {}) as unknown as Record<string, unknown>,
      tenantName: tenant?.name ?? "Utility",
    };
  },
});

// ── Run history ──────────────────────────────────────────────────────────────

export const listRuns = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    requireAdminRole(user.role);
    await assertTenantActive(ctx, user);
    if (!user.tenantId) return [];
    return await ctx.db
      .query("analystRuns")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", user.tenantId!))
      .order("desc")
      .take(50);
  },
});

export const clearHistory = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    requireAdminRole(user.role);
    await assertTenantActive(ctx, user);
    if (!user.tenantId) return;
    const runs = await ctx.db
      .query("analystRuns")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", user.tenantId!))
      .collect();
    for (const run of runs) await ctx.db.delete(run._id);
  },
});

/** Delete a single analyst run from the history (owner-tenant, admin only). */
export const deleteRun = mutation({
  args: { id: v.id("analystRuns") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    requireAdminRole(user.role);
    await assertTenantActive(ctx, user);
    const run = await ctx.db.get(args.id);
    if (!run || run.tenantId !== user.tenantId) {
      throw new Error("Analysis run not found");
    }
    await ctx.db.delete(args.id);
  },
});

export const updateRunStatus = internalMutation({
  args: {
    runId: v.id("analystRuns"),
    answer: v.optional(v.string()),
    error: v.optional(v.string()),
    toolCalls: v.optional(
      v.array(
        v.object({ tool: v.string(), input: v.string(), summary: v.string() }),
      ),
    ),
    model: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    requireAdminRole(user.role);
    const patch: Record<string, unknown> = { status: args.error ? "error" : "done", finishedAt: Date.now() };
    if (args.answer !== undefined) patch.answer = args.answer;
    if (args.error !== undefined) patch.error = args.error;
    if (args.toolCalls !== undefined) patch.toolCalls = args.toolCalls;
    if (args.model !== undefined) patch.model = args.model;
    // The user may delete a run while it is still answering (e.g. a wedged
    // run) — completing into a deleted row would crash the action.
    const run = await ctx.db.get(args.runId);
    if (!run) return;
    // Terminal-state safety: if the run was already reaped as "error" by the
    // stale sweep, a very late completion from the original action must not
    // resurrect it with stale content.
    if (run.status !== "answering") return;
    await ctx.db.patch(args.runId, patch);
  },
});

export const createRun = internalMutation({
  args: {
    tenantId: v.id("tenants"),
    userId: v.id("users"),
    question: v.string(),
    level: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ctx.db.insert("analystRuns", {
      tenantId: args.tenantId,
      question: args.question.trim().slice(0, 2000),
      status: "answering",
      startedBy: args.userId,
      level: args.level,
      createdAt: Date.now(),
    });
  },
});

/**
 * Finalize runs wedged in "answering": the covering action crashed without
 * reaching its catch (OOM, deploy restart) or a timeout exceeded any sane
 * model duration. Such runs would otherwise spin "analyzing…" forever.
 *
 * Freshness is measured against a run's LAST HEARTBEAT (`updatedAt`), not
 * `createdAt`: the action heartbeats between rounds, so a legitimately
 * long-running analysis (slow multi-round agent loop, 12 steps × slow model)
 * is never reaped while it is still making progress. A run is stale only
 * when NO heartbeat arrived within STALE_RUN_MS — far longer than any round
 * — which can only mean the action is gone (crash, deploy restart).
 *
 * Terminal-state safety: `updateRunStatus` (the action's completion path)
 * ignores runs whose status is no longer "answering", so a late completion
 * for a run already reaped as failed can never overwrite the terminal state
 * with stale content. This reap is likewise re-run-safe (idempotent).
 */
const STALE_RUN_MS = 10 * 60 * 1000; // no-heartbeat window; >> per-round time

export const reapStaleRuns = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const user = await ctx.db.get(userId);
    if (!user) throw new Error("Not authenticated");
    requireAdminRole(user.role);
    await assertTenantActive(ctx, user);
    if (!user.tenantId) return { reaped: 0 };
    const tenantId: Id<"tenants"> = user.tenantId;
    const cutoff = Date.now() - STALE_RUN_MS;
    const stale = await ctx.db
      .query("analystRuns")
      .withIndex("by_tenant_recent", (q) => q.eq("tenantId", tenantId))
      .order("desc")
      .take(50)
      .then((rows) => rows.filter((r) => r.status === "answering" && (r.updatedAt ?? r.createdAt) < cutoff));
    for (const run of stale) {
      await ctx.db.patch(run._id, {
        status: "error",
        error: "This analysis was interrupted and did not finish — press retry to run it again.",
        finishedAt: Date.now(),
      });
    }
    return { reaped: stale.length };
  },
});

/**
 * Heartbeat: the ask action touches `updatedAt` between rounds so the
 * reaper can tell "still working" from "gone". Internal-only.
 */
export const heartbeat = internalMutation({
  args: { runId: v.id("analystRuns") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.runId, { updatedAt: Date.now() });
  },
});

// ── The agent action ─────────────────────────────────────────────────────────

export const ask = action({
  args: { question: v.string(), level: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ answer: string; toolCalls: { tool: string; input: string; summary: string }[] }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    const viewer = (await ctx.runQuery(internal.analyst.viewer, { userId })) as {
      role: string | undefined;
      tenantId: Id<"tenants"> | null;
      mustChangePassword: boolean;
    } | null;
    if (!viewer) throw new Error("Not authenticated");
    assertPasswordReady(viewer);
    requireAdminRole(viewer.role);
    // Archive gate (action ctx has no db — probe via internal query).
    if (viewer.tenantId) {
      const archived = (await ctx.runQuery(internal.tenants.isArchivedInternal, {
        tenantId: viewer.tenantId,
      })) as boolean;
      if (archived) {
        throw new Error(
          "This workspace has been archived by the platform administrator. Access is disabled.",
        );
      }
    }
    if (!viewer.tenantId) throw new Error("No tenant assigned");
    const tenantId: Id<"tenants"> = viewer.tenantId;

    // Duplicate-request prevention, scoped to the CALLING USER: the same
    // admin double-submitting is rejected, but two different admins in one
    // tenant may analyze independently in parallel. Deduplication here is
    // not a concurrency limit — each user may have exactly one in-flight run
    // in the fresh window; parallel analyses across users are allowed.
    const duplicate = (await ctx.runQuery(internal.analyst.hasActiveRunForUser, {
      tenantId,
      userId,
      maxAgeMs: 60_000,
    })) as boolean;
    if (duplicate) {
      throw new Error("You already have an analysis running — wait for it to finish before submitting another.");
    }

    const question = args.question.trim().slice(0, 2000);
    const level = typeof args.level === "string" && args.level.trim() ? args.level.trim() : undefined;
    const runId = (await ctx.runMutation(internal.analyst.createRun, {
      tenantId,
      userId,
      question,
      level,
    })) as Id<"analystRuns">;

    const { settings, tenantName } = (await ctx.runQuery(internal.analyst.runContext, {
      tenantId,
    })) as { settings: Record<string, unknown>; tenantName: string };

    // ── Provider + credential resolution (tenant settings → platform env) ──
    const provider = normalizeProvider(settings.aiProvider as string | undefined);
    const tenantKey =
      provider === "openai"
        ? (settings.openaiApiKey as string | undefined)
        : (settings.geminiApiKey as string | undefined);
    const envKey = provider === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY;
    const apiKey = tenantKey || envKey;
    if (!apiKey) {
      const msg =
        provider === "openai"
          ? "OpenAI API key not configured — set it in Settings → AI agent, or the platform Keys panel."
          : "Gemini API key not configured — set it in Settings → AI agent, or the platform Keys panel.";
      await ctx.runMutation(internal.analyst.updateRunStatus, { runId, error: msg });
      throw new Error(msg);
    }

    // Tenant-customized model (free-text in Settings). Empty/whitespace
    // falls back to the provider default; anything else is used as-is.
    const model: string = resolveModel(provider, settings.aiModel as string | undefined);
    let openaiBaseUrl: string | undefined;
    try {
      openaiBaseUrl =
        provider === "openai"
          ? normalizeApprovedOpenAiBaseUrl(
              typeof settings.openaiBaseUrl === "string" ? settings.openaiBaseUrl : undefined,
            )
          : undefined;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Invalid OpenAI endpoint";
      await ctx.runMutation(internal.analyst.updateRunStatus, { runId, error: msg });
      throw new Error(msg);
    }

    // Collect the tenant dataset once per run (read-only, in-memory tools),
    // page by page: single query results cap arrays at 8,192 documents.
    // Wrapped so ANY failure here (timeout, memory) still closes the run —
    // a run must never be left in "answering" forever.
    let data: AnalystData;
    try {
      data = {} as AnalystData;
      for (const table of ANALYST_TABLES) {
        const docs: Record<string, unknown>[] = [];
        let cursor: string | undefined;
        for (;;) {
          const page = (await ctx.runQuery(internal.analyst.collectPage, {
            tenantId,
            table,
            cursor,
            numItems: 2000,
          })) as { docs: Record<string, unknown>[]; isDone: boolean; continueCursor: string };
          docs.push(...page.docs);
          if (page.isDone) break;
          cursor = page.continueCursor;
        }
        data[table] = docs;
      }
    } catch (e) {
      const msg = `Failed to load tenant data: ${e instanceof Error ? e.message : String(e)}`;
      await ctx.runMutation(internal.analyst.updateRunStatus, { runId, error: msg.slice(0, 800) });
      throw new Error(msg);
    }
    const lookups = buildLookups(data);
    const now = Date.now();
    const tctx: ToolContext = { data, tenantId, lookups, settings, now };

    const systemPrompt = buildSystemPrompt({
      today: new Date(now).toISOString().slice(0, 10),
      currency: String(settings.currency ?? "USD"),
      tenantName,
      zones: (settings.zones as string[] | undefined) ?? [],
      vatEnabled: Boolean(settings.vatEnabled),
      vatRatePercent: typeof settings.vatRatePercent === "number" ? settings.vatRatePercent : undefined,
      level,
      extraInstructions: typeof settings.aiPromptExtra === "string" ? settings.aiPromptExtra : undefined,
    });

    // Provider-neutral function-calling loop (Gemini + OpenAI-compatible).
    const functionDeclarations: ToolDecl[] = [
      {
        name: "overview",
        description: "Tenant snapshot: counts, money KPIs (billed/collected/outstanding/expenses), usage, period. Call first for general questions.",
        parameters: { type: "object", properties: {} },
      },
      {
        name: "insights",
        description:
          "Proactive health report: prioritized issues across payments, collectors, operators, expenses, consumption, network — each with severity, implication, and recommended action. Call first for diagnostic questions.",
        parameters: { type: "object", properties: {} },
      },
      {
        name: "queryData",
        description:
          "Read-only query over whitelisted resources: clients, cabinets, tvCables, switches, readings, bills, payments, expenses, expenseCategories, users, tasks, zoneStaffAssignments.",
        parameters: {
          type: "object",
          properties: {
            resource: { type: "string", description: "one of the whitelisted resources" },
            filters: { type: "object", description: 'field → value or {eq,ne,gt,gte,lt,lte,in} — fields prefixed like "bills.year"' },
            select: { type: "array", items: { type: "string" }, description: 'fields to return, e.g. ["bills.total","bills.status"]' },
            groupBy: { type: "string", description: 'field to group by, e.g. "bills.month"' },
            aggregate: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  field: { type: "string" },
                  fn: { type: "string", description: "sum | count | avg | min | max" },
                },
                required: ["fn"],
              },
              description: "aggregations for groupBy, e.g. [{field:'bills.total',fn:'sum'}]",
            },
            sort: {
              type: "object",
              properties: { by: { type: "string" }, dir: { type: "string", description: "asc | desc" } },
            },
            limit: { type: "integer", description: "1..200, default 50" },
          },
          required: ["resource"],
        },
      },
      {
        name: "calculate",
        description: 'Safe arithmetic on integer cents: + - * / % ^ and parentheses. e.g. expression: "(approved / billed) * 100"',
        parameters: {
          type: "object",
          properties: { expression: { type: "string" } },
          required: ["expression"],
        },
      },
    ];

    const toolLog: { tool: string; input: string; summary: string }[] = [];
    const contents: AgentMessage[] = [
      { role: "user", parts: [{ text: question }] },
    ];

    // One provider-dispatched round-trip. `withTools=false` omits tool
    // declarations entirely (ai-providers drops empty tool arrays from both
    // wire bodies) so the model must answer in plain text — used by the
    // forced wrap-up round.
    const callTurn = (messages: AgentMessage[], withTools: boolean) =>
      callAi(
        provider === "openai"
          ? {
              provider,
              apiKey,
              model,
              baseUrl: openaiBaseUrl ?? "https://api.openai.com/v1",
              systemPrompt,
              messages,
              tools: withTools ? functionDeclarations : [],
              temperature: 0.2,
              maxOutputTokens: 16384,
            }
          : {
              provider,
              apiKey,
              model,
              systemPrompt,
              messages,
              tools: withTools ? functionDeclarations : [],
              temperature: 0.2,
              maxOutputTokens: 16384,
            },
      );

    let answer = "";
    let failure: string | undefined;

    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        // Heartbeat so the stale reaper knows this run is alive. Fire and
        // forget — a heartbeat failure must never break the analysis, but it
        // IS an operational signal, so log it (Convex dashboard) without
        // exposing anything to the user.
        await ctx
          .runMutation(internal.analyst.heartbeat, { runId })
          .catch((e) => {
            console.warn(`analyst heartbeat failed for run ${runId}: ${e instanceof Error ? e.message : String(e)}`);
          });
        const turn = await callTurn(contents, true);

        if (turn.toolCalls.length === 0) {
          answer = turn.text.trim();
          break;
        }

        // Echo the assistant turn (capped to the calls we will actually
        // execute, so every echoed tool_call gets exactly one result), then
        // run the tools and append the results. OpenAI validates each "tool"
        // message's tool_call_id against the immediately preceding assistant
        // message — ai-providers assigns and pairs those ids during
        // conversion, so no ids are stashed here.
        const executed = turn.toolCalls.slice(0, MAX_CALLS_PER_ROUND);
        const assistantParts: AgentPart[] = [
          ...(turn.text ? [{ text: turn.text }] : []),
          ...executed.map((c) => ({ toolCall: { name: c.name, args: c.args } })),
        ];
        contents.push({ role: "model", parts: assistantParts });

        const resultParts: AgentPart[] = [];
        for (const call of executed) {
          const name = String(call.name ?? "");
          const { result, summary } = runTool(name, call.args ?? {}, tctx);
          if (toolLog.length < MAX_TOOL_LOG) {
            toolLog.push({ tool: name, input: (JSON.stringify(call.args ?? {}) ?? "").slice(0, 200), summary });
          }
          resultParts.push({ toolResult: { name, result } });
        }
        contents.push({ role: "user", parts: resultParts });
      }
      // Tool budget exhausted with no text answer — force ONE final wrap-up
      // round with no tools declared, so the model must answer from the data
      // already gathered instead of throwing the whole run away. If this call
      // itself errors or comes back empty, fall through to the failure path.
      if (!answer && !failure) {
        contents.push({
          role: "user",
          parts: [
            {
              text: "Tool-use limit reached. Do not attempt any more tool calls. Using ONLY the data already gathered above, write your final answer to the original question now.",
            },
          ],
        });
        const wrap = await callTurn(contents, false);
        answer = wrap.text.trim();
      }
      if (!answer && !failure) failure = "The model did not return an answer (tool-loop limit reached).";
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }

    if (failure) {
      await ctx.runMutation(internal.analyst.updateRunStatus, {
        runId,
        error: failure.slice(0, 800),
        toolCalls: toolLog,
        model,
      });
      return { answer: "", toolCalls: toolLog };
    }

    await ctx.runMutation(internal.analyst.updateRunStatus, {
      runId,
      answer: answer.slice(0, 20000),
      toolCalls: toolLog,
      model,
    });
    return { answer, toolCalls: toolLog };
  },
});
