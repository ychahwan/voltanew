import { migrations } from "./rollupStatus";
import {
  indexCabinetForBackfill,
  indexClientForBackfill,
  indexSwitchForBackfill,
  indexTvCableForBackfill,
  indexReadingForBackfill,
} from "./overviewAggregates";
import {
  indexBillForPeriodBackfill,
  indexBillForDirectoryBackfill,
  indexBillForClientBalanceBackfill,
  indexPaymentForBackfill,
  indexPaymentForPeriodBackfill,
  indexPaymentForClientBalanceBackfill,
  indexExpenseForAnalyticsBackfill,
  indexExpenseDirectoryForBackfill,
  indexOverdueBillForBackfill,
  validateBillPeriodPaymentsForAnalytics,
} from "./financialAggregates";

/** Idempotent, resumable backfill. Run only after deploying component config. */
export const backfillClients = migrations.define({
  table: "clients",
  migrateOne: async (ctx, client) => {
    await indexClientForBackfill(ctx, client);
  },
});

export const backfillCabinets = migrations.define({
  table: "cabinets",
  migrateOne: async (ctx, cabinet) => {
    await indexCabinetForBackfill(ctx, cabinet);
  },
});

export const backfillTvCables = migrations.define({
  table: "tvCables",
  migrateOne: async (ctx, cable) => {
    await indexTvCableForBackfill(ctx, cable);
  },
});

export const backfillSwitches = migrations.define({
  table: "switches",
  migrateOne: async (ctx, networkSwitch) => {
    await indexSwitchForBackfill(ctx, networkSwitch);
  },
});

export const backfillReadingPeriodCounts = migrations.define({
  table: "readings",
  migrateOne: async (ctx, reading) => {
    await indexReadingForBackfill(ctx, reading);
  },
});

export const backfillPayments = migrations.define({
  table: "payments",
  migrateOne: async (ctx, payment) => {
    await indexPaymentForBackfill(ctx, payment);
  },
});

/** Historical bill facts used by period-aware Overview analytics. */
export const backfillPeriodBills = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    await indexBillForPeriodBackfill(ctx, bill);
  },
});

/** Includes all bill states for the Bills screen period jump list. */
export const backfillBillPeriodDirectory = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    await indexBillForDirectoryBackfill(ctx, bill);
  },
});

/** Exact dashboard expense summaries, maintained per date, currency, and category. */
export const backfillExpenseAnalytics = migrations.define({
  table: "expenses",
  migrateOne: async (ctx, expense) => {
    await indexExpenseForAnalyticsBackfill(ctx, expense);
  },
});

/** Exact date/month/status/currency expense counts for the Expenses grid. */
export const backfillExpenseDirectoryCounts = migrations.define({
  table: "expenses",
  migrateOne: async (ctx, expense) => {
    await indexExpenseDirectoryForBackfill(ctx, expense);
  },
});

/**
 * Approved payment facts are attributed to the bill's period, not the date
 * the payment was entered. Invalid or void-bill associations stop the
 * backfill so operators can review them before exact totals are exposed.
 */
export const backfillPeriodPayments = migrations.define({
  table: "payments",
  migrateOne: async (ctx, payment) => {
    await indexPaymentForPeriodBackfill(ctx, payment);
  },
});

/** Additional client/currency keys allow exact balance reads without scanning the ledger. */
export const backfillClientBalanceBills = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    await indexBillForClientBalanceBackfill(ctx, bill);
  },
});

export const backfillClientBalancePayments = migrations.define({
  table: "payments",
  migrateOne: async (ctx, payment) => {
    await indexPaymentForClientBalanceBackfill(ctx, payment);
  },
});

/** Per-bill outstanding contributions used by the date-range overdue report. */
export const backfillOverdueBills = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    const [paymentValidation] = await migrations.getStatus(ctx, {
      migrations: ["overviewRollups:validatePeriodPaymentTotals"],
    });
    if (paymentValidation?.state !== "success" || !paymentValidation.isDone) {
      throw new Error("Complete period payment backfill and validation before building overdue totals");
    }
    await indexOverdueBillForBackfill(ctx, bill);
  },
});

/** Final pass proves each bill's approved payment sum does not exceed total. */
export const validatePeriodPaymentTotals = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    const [payments] = await migrations.getStatus(ctx, {
      migrations: ["overviewRollups:backfillPeriodPayments"],
    });
    if (payments?.state !== "success" || !payments.isDone) {
      throw new Error("Complete the period payment backfill before validating bill totals");
    }
    await validateBillPeriodPaymentsForAnalytics(ctx, bill);
  },
});

/** Validate per-bill non-overpayment before net client totals become authoritative. */
export const validateClientBalanceTotals = migrations.define({
  table: "bills",
  migrateOne: async (ctx, bill) => {
    const [periodValidation, clientPayments] = await migrations.getStatus(ctx, {
      migrations: [
        "overviewRollups:validatePeriodPaymentTotals",
        "overviewRollups:backfillClientBalancePayments",
      ],
    });
    if (periodValidation?.state !== "success" || !periodValidation.isDone ||
      clientPayments?.state !== "success" || !clientPayments.isDone) {
      throw new Error("Complete bill/payment rollups before validating client balances");
    }
    await validateBillPeriodPaymentsForAnalytics(ctx, bill);
  },
});

export const run = migrations.runner();

export {
  clientBalanceRollupReady,
  billPeriodDirectoryRollupReady,
  expenseAnalyticsRollupReady,
  expenseDirectoryCountRollupReady,
  overviewRollupsReady,
  overdueRollupReady,
  paymentTotalsRollupReady,
  periodAnalyticsRollupReady,
} from "./rollupStatus";
