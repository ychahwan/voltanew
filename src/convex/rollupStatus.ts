import { Migrations } from "@convex-dev/migrations";
import { components } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import schema from "./schema";

/** Shared migration registry/status reader, kept separate to avoid trigger cycles. */
export const migrations = new Migrations(components.migrations, {
  schema,
  internalMutation,
  migrationsLocationPrefix: "overviewRollups:",
  defaultBatchSize: 100,
});

type MigrationContext = Parameters<typeof migrations.getStatus>[0];

async function migrationsComplete(
  ctx: MigrationContext,
  names: string[],
): Promise<boolean> {
  try {
    const statuses = await migrations.getStatus(ctx, { migrations: names });
    return statuses.every((status) => status?.state === "success" && status.isDone);
  } catch {
    // During a rolling deployment, use the bounded legacy path until the
    // migration component and all required backfills are available.
    return false;
  }
}

export async function overviewRollupsReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, [
    "overviewRollups:backfillClients",
    "overviewRollups:backfillCabinets",
  ]);
}

export async function networkDirectoryCountsReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, [
    "overviewRollups:backfillTvCables",
    "overviewRollups:backfillSwitches",
  ]);
}

export async function readingPeriodCountsReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, ["overviewRollups:backfillReadingPeriodCounts"]);
}

export async function paymentTotalsRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, ["overviewRollups:backfillPayments"]);
}

export async function periodAnalyticsRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, [
    "overviewRollups:backfillPeriodBills",
    "overviewRollups:backfillPeriodPayments",
    "overviewRollups:validatePeriodPaymentTotals",
  ]);
}

export async function billPeriodDirectoryRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, ["overviewRollups:backfillBillPeriodDirectory"]);
}

export async function expenseAnalyticsRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, ["overviewRollups:backfillExpenseAnalytics"]);
}

export async function expenseDirectoryCountRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, ["overviewRollups:backfillExpenseDirectoryCounts"]);
}

export async function clientBalanceRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, [
    "overviewRollups:backfillPeriodBills",
    "overviewRollups:backfillPeriodPayments",
    "overviewRollups:validatePeriodPaymentTotals",
    "overviewRollups:backfillClientBalanceBills",
    "overviewRollups:backfillClientBalancePayments",
    "overviewRollups:validateClientBalanceTotals",
  ]);
}

export async function overdueRollupReady(ctx: MigrationContext) {
  return await migrationsComplete(ctx, [
    "overviewRollups:backfillPeriodBills",
    "overviewRollups:backfillPeriodPayments",
    "overviewRollups:validatePeriodPaymentTotals",
    "overviewRollups:backfillOverdueBills",
  ]);
}
