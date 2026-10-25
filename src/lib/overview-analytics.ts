export type OverviewAnalyticsRow =
  | {
      kind: "bill";
      year: number;
      month: number;
      currency: "USD" | "LBP";
      total: number;
      collected: number;
      cash: number;
      transfer: number;
      status: "open" | "partial" | "paid" | "void";
    }
  | { kind: "unavailable"; reason: "history_limit" | "invalid_financial_data" };

export type OverviewAnalytics =
  | {
      available: true;
      trend: Array<{
        key: string;
        label: string;
        billed: number;
        collected: number;
        outstanding: number;
        billCount: number;
      }>;
      methodTotals: { cash: number; transfer: number };
      outcome: { paid: number; partial: number; open: number; total: number };
    }
  | { available: false; reason: "history_limit" | "invalid_financial_data" | "mixed_currencies" };

/** Reduce fully loaded, compact bill pages. Call only after pagination ends. */
export function summarizeOverviewAnalytics(
  sourceRows: readonly OverviewAnalyticsRow[],
  year: number,
  month: number,
): OverviewAnalytics {
  const issue = sourceRows.find((row) => row.kind === "unavailable");
  if (issue?.kind === "unavailable") return { available: false, reason: issue.reason };

  const rows = sourceRows.filter(
    (row): row is Extract<OverviewAnalyticsRow, { kind: "bill" }> =>
      row.kind === "bill" && row.status !== "void",
  );
  if (rows.some((row) =>
    !Number.isSafeInteger(row.total) || row.total < 0 ||
    !Number.isSafeInteger(row.collected) || row.collected < 0 || row.collected > row.total ||
    !Number.isSafeInteger(row.cash) || row.cash < 0 ||
    !Number.isSafeInteger(row.transfer) || row.transfer < 0 ||
    (row.year === year && row.month === month && row.cash + row.transfer !== row.collected)
  )) return { available: false, reason: "invalid_financial_data" };
  const currencies = new Set(rows.map((row) => row.currency));
  if (currencies.size > 1) return { available: false, reason: "mixed_currencies" };

  const periods = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(year, month - 1 - (5 - index), 1);
    return { year: date.getFullYear(), month: date.getMonth() + 1 };
  });
  const trend = periods.map((period) => {
    const periodRows = rows.filter((row) => row.year === period.year && row.month === period.month);
    const billed = periodRows.reduce((sum, row) => sum + row.total, 0);
    const collected = periodRows.reduce((sum, row) => sum + row.collected, 0);
    return {
      key: `${period.year}-${String(period.month).padStart(2, "0")}`,
      label: `${period.month}/${String(period.year).slice(2)}`,
      billed,
      collected,
      outstanding: Math.max(0, billed - collected),
      billCount: periodRows.length,
    };
  });
  const currentRows = rows.filter((row) => row.year === year && row.month === month);
  const methodTotals = {
    cash: currentRows.reduce((sum, row) => sum + row.cash, 0),
    transfer: currentRows.reduce((sum, row) => sum + row.transfer, 0),
  };
  const outcome = {
    paid: currentRows.filter((row) => row.status === "paid").length,
    partial: currentRows.filter((row) => row.status === "partial").length,
    open: currentRows.filter((row) => row.status === "open").length,
    total: currentRows.length,
  };
  if (
    trend.some((row) => !Number.isSafeInteger(row.billed) || !Number.isSafeInteger(row.collected)) ||
    !Number.isSafeInteger(methodTotals.cash) || !Number.isSafeInteger(methodTotals.transfer)
  ) return { available: false, reason: "invalid_financial_data" };

  return { available: true, trend, methodTotals, outcome };
}
