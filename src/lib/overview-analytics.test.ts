import { describe, expect, it } from "vitest";
import { summarizeOverviewAnalytics, type OverviewAnalyticsRow } from "./overview-analytics";

describe("summarizeOverviewAnalytics", () => {
  it("combines six-month totals and current-period collection health", () => {
    const rows: OverviewAnalyticsRow[] = [
      { kind: "bill", year: 2026, month: 5, currency: "USD", total: 100, collected: 20, cash: 0, transfer: 0, status: "partial" },
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 100, collected: 60, cash: 40, transfer: 20, status: "partial" },
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 50, collected: 50, cash: 0, transfer: 50, status: "paid" },
    ];
    const result = summarizeOverviewAnalytics(rows, 2026, 10);
    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.trend.find((row) => row.key === "2026-05")).toMatchObject({
      billed: 100, collected: 20, outstanding: 80, billCount: 1,
    });
    expect(result.trend.find((row) => row.key === "2026-10")).toMatchObject({
      billed: 150, collected: 110, outstanding: 40, billCount: 2,
    });
    expect(result.trend).toHaveLength(6);
    expect(result.methodTotals).toEqual({ cash: 40, transfer: 70 });
    expect(result.outcome).toEqual({ paid: 1, partial: 1, open: 0, total: 2 });
  });

  it("fails closed for mixed currencies, backend overflow and unsafe combined totals", () => {
    expect(summarizeOverviewAnalytics([
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 100, collected: 0, cash: 0, transfer: 0, status: "open" },
      { kind: "bill", year: 2026, month: 9, currency: "LBP", total: 100, collected: 0, cash: 0, transfer: 0, status: "open" },
    ], 2026, 10)).toEqual({ available: false, reason: "mixed_currencies" });
    expect(summarizeOverviewAnalytics([
      { kind: "unavailable", reason: "history_limit" },
    ], 2026, 10)).toEqual({ available: false, reason: "history_limit" });
    expect(summarizeOverviewAnalytics([
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: Number.MAX_SAFE_INTEGER, collected: 0, cash: 0, transfer: 0, status: "open" },
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 1, collected: 0, cash: 0, transfer: 0, status: "open" },
    ], 2026, 10)).toEqual({ available: false, reason: "invalid_financial_data" });
    expect(summarizeOverviewAnalytics([
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 100, collected: 0, cash: 50, transfer: 0, status: "open" },
    ], 2026, 10)).toEqual({ available: false, reason: "invalid_financial_data" });
    const voidOnly = summarizeOverviewAnalytics([
      { kind: "bill", year: 2026, month: 10, currency: "USD", total: 100, collected: 0, cash: 0, transfer: 0, status: "void" },
    ], 2026, 10);
    expect(voidOnly.available).toBe(true);
    if (voidOnly.available) expect(voidOnly.outcome.total).toBe(0);
  });
});
