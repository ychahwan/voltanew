/** Shared types for the Home dashboard. One summary object feeds every card. */

export type PeriodKey = "today" | "week" | "month";
export type Period = "Today" | "Week" | "Month";

/** Integer cents. Currencies are NEVER added together. */
export interface CurrencyTotal {
  currency: string;
  total: number;
}

/**
 * A trend series either carries 7 real points or is explicitly unavailable.
 * The backend exposes no time series yet (see TODO in useHomeSummary), so the
 * cards must be able to render honestly when `available` is false.
 */
export interface TrendSeries {
  points: number[];
  available: boolean;
}

export interface CollectorSummary {
  id: string;
  name: string;
  totals: CurrencyTotal[];
}

export interface OperatorSummary {
  id: string;
  name: string;
  inProgress: number;
  todo: number;
  /** Open tasks assigned to this operator. */
  total: number;
}

export interface CabinetAttentionItem {
  id: string;
  name: string;
  status: "warning" | "offline";
  detail: string;
  /** No load/last-seen data exists on cabinets yet — omitted, not invented. */
  loadPct?: number;
}

export interface CabinetsSummary {
  total: number;
  online: number;
  warning: number;
  offline: number;
  /** 0–100, rounded. */
  healthyPct: number;
  attention: CabinetAttentionItem[];
}

export interface HomeSummary {
  isLoading: boolean;
  collectionActivityLoading: boolean;
  collectionTotalsLoading: boolean;
  expensesLoading: boolean;
  taskSummaryLoading: boolean;
  cabinetSummaryLoading: boolean;
  /** Refresh failed while data is still on screen. */
  isError: boolean;
  refetch: () => Promise<void>;
  isRefreshing: boolean;
  period: PeriodKey;
  periodLabel: string;
  firstName: string;
  roleLabel: string;
  /** Drives the hero avatar dot. */
  stationStatus: "operational" | "maintenance" | "offline";
  collected: CurrencyTotal[];
  pending: CurrencyTotal[];
  expenses: CurrencyTotal[];
  openTasks: number;
  /** Percent vs the previous period, USD; null when it cannot be computed. */
  deltaCollected: number | null;
  trend: {
    collected: TrendSeries;
    pending: TrendSeries;
    expenses: TrendSeries;
    tasks: TrendSeries;
  };
  collectors: CollectorSummary[];
  operators: OperatorSummary[];
  cabinets: CabinetsSummary | null;
  hasPendingApprovals: boolean;
  tooManyCollections: boolean;
  expensesAllowed: boolean;
}
