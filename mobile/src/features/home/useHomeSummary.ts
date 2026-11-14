import { useCallback, useMemo, useState } from "react";
import { useConvex, useQuery } from "convex/react";
import { api, ROLES } from "@/lib/api";
import { totalsByCurrency } from "@/lib/money";
import { roleLabel as labelForRole } from "@/lib/roles";
import { useCurrentUser } from "@/lib/useCurrentUser";
import type {
  CabinetAttentionItem,
  CabinetsSummary,
  CollectorSummary,
  CurrencyTotal,
  HomeSummary,
  OperatorSummary,
  PeriodKey,
  TrendSeries,
} from "./types";
import { getHomeLoadingState } from "./loading-state";

const DAY = 86_400_000;

const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: "today",
  week: "this week",
  month: "this month",
};

export function periodLabel(period: PeriodKey): string {
  return PERIOD_LABEL[period];
}

/**
 * Current window start + the start of the equivalent PREVIOUS window.
 * Because both `payments.dashboardActivity` calls aggregate everything from
 * their `since` onward, previous-window total = previous - current.
 */
export function periodWindow(period: PeriodKey, now = Date.now()) {
  if (period === "today") {
    const date = new Date(now);
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return { start, previousStart: start - DAY };
  }
  if (period === "week") {
    return { start: now - 7 * DAY, previousStart: now - 14 * DAY };
  }
  const date = new Date(now);
  const start = new Date(date.getFullYear(), date.getMonth(), 1).getTime();
  const previousStart = new Date(date.getFullYear(), date.getMonth() - 1, 1).getTime();
  return { start, previousStart };
}

const UNAVAILABLE: TrendSeries = { points: [], available: false };

function sumByCurrency(rows: { amount: number; currency: string }[]): CurrencyTotal[] {
  return totalsByCurrency(rows);
}

/** Total of one currency inside an already-grouped list. */
function amountIn(totals: CurrencyTotal[], currency: string): number {
  return totals.find((entry) => entry.currency === currency)?.total ?? 0;
}

/** USD when present, else whatever currency the rows actually use. */
function primaryCurrency(rows: { currency: string }[]): string | null {
  if (rows.some((row) => row.currency === "USD")) return "USD";
  return rows[0]?.currency ?? null;
}

/**
 * THE data hook for Home. Every number on the screen — hero amount, the four
 * KPI cards and the collector list — is derived here, from the same arrays,
 * so they cannot disagree (the old screen computed `collected` twice: once
 * all-time and once for the range, which is why it showed $0 and $160.10).
 */
export function useHomeSummary(period: PeriodKey): HomeSummary {
  const client = useConvex();
  const { user } = useCurrentUser();
  const role = user?.role;
  const isAdmin = role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const canViewExpenses =
    isAdmin || role === ROLES.OFFICE_OPERATOR;

  const { start, previousStart } = useMemo(() => periodWindow(period), [period]);

  const settings = useQuery(api.settings.get, isAdmin ? {} : "skip");
  const activity = useQuery(
    api.payments.dashboardActivity,
    isAdmin ? { since: start } : "skip",
  );
  const previousActivity = useQuery(
    api.payments.dashboardActivity,
    isAdmin ? { since: previousStart } : "skip",
  );
  const collectionTotals = useQuery(
    api.payments.totalsByCurrency,
    isAdmin ? {} : "skip",
  );
  const taskSummary = useQuery(api.tasks.dashboardSummary, {});
  const overview = useQuery(api.overview.summary, {});
  const expensesSummary = useQuery(
    api.expenses.summary,
    canViewExpenses ? {} : "skip",
  );

  // Attention lists: bounded first pages, filtered server-side by status.
  const offlinePage = useQuery(
    api.cabinets.directoryPage,
    isAdmin ? { paginationOpts: { numItems: 3, cursor: null }, status: "offline" as const } : "skip",
  );
  const warningPage = useQuery(
    api.cabinets.directoryPage,
    isAdmin
      ? { paginationOpts: { numItems: 3, cursor: null }, status: "maintenance" as const }
      : "skip",
  );

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isError, setIsError] = useState(false);

  const refetch = useCallback(async () => {
    setIsRefreshing(true);
    setIsError(false);
    try {
      // A real server round-trip (Convex subscriptions are live, but a pull
      // must confirm the deployment is reachable before dismissing).
      await Promise.all([
        client.query(api.payments.totalsByCurrency, {}),
        client.query(api.overview.summary, {}),
        client.query(api.tasks.dashboardSummary, {}),
      ]);
    } catch {
      setIsError(true);
    } finally {
      setIsRefreshing(false);
    }
  }, [client]);

  const collectors = useMemo<CollectorSummary[]>(() => {
    if (!activity || activity.tooMany) return [];
    const byCollector = new Map<string, { name: string; rows: { amount: number; currency: string }[] }>();
    for (const entry of activity.byCollectorCurrency) {
      const current = byCollector.get(entry.collectedBy) ?? {
        name: entry.collectorName,
        rows: [],
      };
      current.rows.push({ amount: entry.total, currency: entry.currency });
      byCollector.set(entry.collectedBy, current);
    }
    return [...byCollector.entries()]
      .map(([id, entry]) => ({
        id,
        name: entry.name,
        totals: sumByCurrency(entry.rows),
      }))
      .sort(
        (left, right) =>
          amountIn(right.totals, "USD") - amountIn(left.totals, "USD") ||
          left.name.localeCompare(right.name),
      );
  }, [activity]);

  /**
   * Single source of truth for "collected": the sum of the collector rows,
   * built from the same response. No second query, no second rounding.
   */
  const collected = useMemo<CurrencyTotal[]>(() => {
    if (collectors.length === 0) return [];
    const flattened = collectors.flatMap((collector) =>
      collector.totals.map((entry) => ({ amount: entry.total, currency: entry.currency })),
    );
    return sumByCurrency(flattened);
  }, [collectors]);

  const pending = useMemo<CurrencyTotal[]>(() => {
    if (!collectionTotals || collectionTotals.available === false) return [];
    return collectionTotals.totals
      .filter((entry) => entry.pending > 0)
      .map((entry) => ({ currency: entry.currency, total: entry.pending }));
  }, [collectionTotals]);

  const expenses = useMemo<CurrencyTotal[]>(() => {
    if (!expensesSummary || expensesSummary.available === false) return [];
    const usd =
      period === "today"
        ? expensesSummary.day
        : period === "week"
          ? expensesSummary.week
          : expensesSummary.month;
    const lbp =
      period === "today"
        ? expensesSummary.dayLbp
        : period === "week"
          ? expensesSummary.weekLbp
          : expensesSummary.monthLbp;
    return [
      ...(usd > 0 ? [{ currency: "USD", total: usd }] : []),
      ...(lbp > 0 ? [{ currency: "LBP", total: lbp }] : []),
    ];
  }, [expensesSummary, period]);

  const deltaCollected = useMemo<number | null>(() => {
    if (!activity || !previousActivity) return null;
    if (activity.tooMany || previousActivity.tooMany) return null;
    const currency = primaryCurrency(activity.byCollectorCurrency);
    if (!currency) return null;
    const current = sumByCurrency(
      activity.byCollectorCurrency.map((entry) => ({
        amount: entry.currency === currency ? entry.total : 0,
        currency,
      })),
    );
    const cumulative = sumByCurrency(
      previousActivity.byCollectorCurrency.map((entry) => ({
        amount: entry.currency === currency ? entry.total : 0,
        currency,
      })),
    );
    const previous = amountIn(cumulative, currency) - amountIn(current, currency);
    if (previous <= 0 || amountIn(current, currency) <= 0) return null;
    return Math.round(((amountIn(current, currency) - previous) / previous) * 100);
  }, [activity, previousActivity]);

  const operators = useMemo<OperatorSummary[]>(() => {
    if (!taskSummary?.available) return [];
    return taskSummary.byAssignee.map((row) => ({
      id: row.name,
      name: row.name,
      inProgress: row.inProg,
      todo: row.todo,
      total: row.open,
    }));
  }, [taskSummary]);

  const cabinets = useMemo<CabinetsSummary | null>(() => {
    if (!overview || overview.available === false) return null;
    const warning = overview.maintenanceCabinetCount;
    const offline = overview.offlineCabinetCount;
    const total = overview.cabinetCount;
    const online = Math.max(0, total - warning - offline);

    const toItem = (
      row: { _id: string; code: string; status: string },
      status: CabinetAttentionItem["status"],
    ): CabinetAttentionItem => ({
      id: row._id,
      name: row.code,
      status,
      // Cabinets carry no last-seen / load fields today; do not invent them.
      detail: status === "offline" ? "Offline" : "In maintenance",
    });

    const attention: CabinetAttentionItem[] = [
      ...(offlinePage?.page ?? [])
        .filter((row) => row.status === "offline")
        .map((row) => toItem(row, "offline")),
      ...(warningPage?.page ?? [])
        .filter((row) => row.status === "maintenance")
        .map((row) => toItem(row, "warning")),
    ].slice(0, 3);

    return {
      total,
      online,
      warning,
      offline,
      healthyPct: total > 0 ? Math.round((online / total) * 100) : 0,
      attention,
    };
  }, [offlinePage, overview, warningPage]);

  // Each dashboard section follows only the subscriptions it needs. A slow
  // expense or cabinet query must not make already loaded collection figures
  // look like they are still loading.
  const loading = getHomeLoadingState({
    isAdmin,
    canViewExpenses,
    settingsReady: settings !== undefined,
    activityReady: activity !== undefined,
    previousActivityReady: previousActivity !== undefined,
    collectionTotalsReady: collectionTotals !== undefined,
    taskSummaryReady: taskSummary !== undefined,
    overviewReady: overview !== undefined,
    offlinePageReady: offlinePage !== undefined,
    warningPageReady: warningPage !== undefined,
    expensesReady: expensesSummary !== undefined,
  });

  if (__DEV__ && !loading.isLoading) {
    // Guard the invariant the whole screen depends on.
    for (const entry of collected) {
      const summed = collectors.reduce(
        (total, collector) => total + amountIn(collector.totals, entry.currency),
        0,
      );
      if (summed !== entry.total) {
        console.warn(
          `[home] collectors do not sum to "collected" for ${entry.currency}: ${summed} !== ${entry.total}`,
        );
      }
    }
  }

  return {
    ...loading,
    isError,
    refetch,
    isRefreshing,
    period,
    periodLabel: periodLabel(period),
    firstName: (user?.name ?? "").trim().split(/\s+/)[0] || "there",
    roleLabel: labelForRole(role),
    stationStatus:
      settings?.stationStatus === "maintenance"
        ? "maintenance"
        : settings?.stationStatus === "offline"
          ? "offline"
          : "operational",
    collected,
    pending,
    expenses,
    openTasks: taskSummary?.available ? taskSummary.openCount : 0,
    deltaCollected,
    trend: {
      // TODO(backend): no time-series query exists for collections, pending,
      // expenses or tasks. Sparklines render empty until
      // `payments.trend` / `tasks.trend` land; nothing is faked here.
      collected: UNAVAILABLE,
      pending: UNAVAILABLE,
      expenses: UNAVAILABLE,
      tasks: UNAVAILABLE,
    },
    collectors,
    operators,
    cabinets,
    hasPendingApprovals: Boolean(activity?.hasPending),
    tooManyCollections: Boolean(activity?.tooMany),
    expensesAllowed: canViewExpenses,
  };
}
