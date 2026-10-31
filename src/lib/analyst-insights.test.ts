import { describe, expect, it } from "vitest";
import {
  computeInsights,
  fmtMoneyCents,
  type Dataset,
  type InsightRow,
} from "./analyst-insights";

const NOW = new Date("2026-10-02T12:00:00Z").getTime();
const DAY = 86_400_000;

function base(): Dataset {
  return {
    clients: [],
    cabinets: [],
    tvCables: [],
    switches: [],
    readings: [],
    bills: [],
    payments: [],
    expenses: [],
    expenseCategories: [],
    users: [],
    tasks: [],
    zoneStaffAssignments: [],
    settings: { zones: ["Zone A"] },
  };
}

const user = (id: string, role: string, name: string): InsightRow => ({
  _id: id,
  role,
  name,
});

describe("fmtMoneyCents", () => {
  it("formats cents without float drift", () => {
    expect(fmtMoneyCents(123456)).toBe("1,234.56");
    expect(fmtMoneyCents(-50)).toBe("-0.50");
    expect(fmtMoneyCents(5)).toBe("0.05");
  });
});

describe("payment insights", () => {
  it("flags pending backlog with age-based severity", () => {
    const data = base();
    data.payments = [
      { _id: "p1", status: "pending", amount: 100_00, createdAt: NOW - 10 * DAY },
      { _id: "p2", status: "pending", amount: 50_00, createdAt: NOW - 2 * DAY },
    ];
    const insights = computeInsights(data, NOW);
    const backlog = insights.find((i) => i.id === "payments-pending-backlog");
    expect(backlog).toBeDefined();
    expect(backlog!.severity).toBe("critical"); // 10 days old
    expect(backlog!.detail).toContain("10 days ago");
  });

  it("keeps pending payment totals and the existing severity threshold currency-scoped", () => {
    const data = base();
    data.payments = [
      { status: "pending", amount: 300_000, currency: "USD", createdAt: NOW },
      { status: "pending", amount: 300_000, currency: "LBP", createdAt: NOW },
    ];
    const backlog = computeInsights(data, NOW).find((i) => i.id === "payments-pending-backlog");
    expect(backlog?.severity).toBe("warning");
    expect(backlog?.title).toContain("LBP 3,000.00");
    expect(backlog?.title).toContain("USD 3,000.00");
    expect(backlog?.title).not.toContain("6,000.00");
  });

  it("flags overdue bills with remaining due", () => {
    const data = base();
    data.bills = [
      {
        _id: "b1",
        status: "open",
        total: 200_00,
        paidAmount: 50_00,
        pendingAmount: 0,
        dueDate: NOW - 40 * DAY,
      },
      { _id: "b2", status: "paid", total: 500_00, paidAmount: 500_00, dueDate: NOW - DAY },
      { _id: "b3", status: "void", total: 900_00, dueDate: NOW - DAY },
    ];
    const insights = computeInsights(data, NOW);
    const overdue = insights.find((i) => i.id === "payments-overdue-bills");
    expect(overdue).toBeDefined();
    expect(overdue!.detail).toContain("40 days");
    expect(overdue!.title).toContain("150.00"); // 200 - 50 paid
  });

  it("reports overdue balances separately by bill currency", () => {
    const data = base();
    data.bills = [
      { status: "open", total: 200_000, paidAmount: 0, pendingAmount: 0, currency: "USD", dueDate: NOW - DAY },
      { status: "open", total: 300_000, paidAmount: 0, pendingAmount: 0, currency: "LBP", dueDate: NOW - DAY },
    ];
    const overdue = computeInsights(data, NOW).find((i) => i.id === "payments-overdue-bills");
    expect(overdue?.title).toContain("USD 2,000.00");
    expect(overdue?.title).toContain("LBP 3,000.00");
    expect(overdue?.title).not.toContain("5,000.00");
  });

  it("ignores void and fully covered bills in overdue math", () => {
    const data = base();
    data.bills = [
      // Fully covered via approved + pending: not overdue.
      {
        _id: "b1",
        status: "open",
        total: 100_00,
        paidAmount: 60_00,
        pendingAmount: 40_00,
        dueDate: NOW - 5 * DAY,
      },
    ];
    const insights = computeInsights(data, NOW);
    expect(insights.find((i) => i.id === "payments-overdue-bills")).toBeUndefined();
  });

  it("raises high rejection rate only with enough sample", () => {
    const data = base();
    data.payments = Array.from({ length: 6 }, (_, i) => ({
      _id: `r${i}`,
      status: "rejected",
      amount: 10_00,
      createdAt: NOW,
    })).concat(
      Array.from({ length: 4 }, (_, i) => ({
        _id: `a${i}`,
        status: "approved",
        amount: 10_00,
        createdAt: NOW,
      })),
    );
    const insights = computeInsights(data, NOW);
    const rej = insights.find((i) => i.id === "payments-high-rejection-rate");
    expect(rej).toBeDefined();
    expect(rej!.title).toContain("60%");
  });
});

describe("collector insights", () => {
  it("flags a silent collector assigned to a zone", () => {
    const data = base();
    data.users = [user("u1", "collector", "Karim")];
    data.zoneStaffAssignments = [{ zone: "Zone A", userId: "u1", kind: "collector" }];
    const insights = computeInsights(data, NOW);
    const silent = insights.find((i) => i.id === "collector-silent-u1");
    expect(silent).toBeDefined();
    expect(silent!.severity).toBe("warning");
    expect(silent!.detail).toContain("Zone A");
  });

  it("flags low approval rate under 85%", () => {
    const data = base();
    data.users = [user("u1", "collector", "Karim")];
    data.payments = [
      ...Array.from({ length: 3 }, (_, i) => ({
        _id: `a${i}`,
        collectedBy: "u1",
        status: "approved",
        amount: 100_00,
        createdAt: NOW,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        _id: `r${i}`,
        collectedBy: "u1",
        status: "rejected",
        amount: 100_00,
        createdAt: NOW,
      })),
    ];
    const insights = computeInsights(data, NOW);
    const low = insights.find((i) => i.id === "collector-low-approval-u1");
    expect(low).toBeDefined();
    expect(low!.title).toContain("50%");
  });

  it("keeps collector recorded and approved totals separated by currency", () => {
    const data = base();
    data.users = [user("u1", "collector", "Karim")];
    data.payments = [
      ...Array.from({ length: 3 }, () => ({ collectedBy: "u1", status: "approved", amount: 100_000, currency: "USD" })),
      ...Array.from({ length: 3 }, () => ({ collectedBy: "u1", status: "rejected", amount: 100_000, currency: "LBP" })),
    ];
    const low = computeInsights(data, NOW).find((i) => i.id === "collector-low-approval-u1");
    expect(low?.detail).toContain("LBP 0.00");
    expect(low?.detail).toContain("of LBP 3,000.00");
    expect(low?.detail).toContain("USD 3,000.00 approved");
    expect(low?.detail).toContain("USD 3,000.00 recorded");
  });

  it("flags a zone with no collector", () => {
    const data = base();
    data.cabinets = [{ _id: "c1", zone: "Zone A", name: "Cab A" }];
    // settings.zones has "Zone A" but no assignment rows.
    const insights = computeInsights(data, NOW);
    const gap = insights.find((i) => i.id === "collectors-zone-uncovered-Zone A");
    expect(gap).toBeDefined();
    expect(gap!.severity).toBe("warning");
  });
});

describe("operator insights", () => {
  it("flags missing readings for the current period", () => {
    const data = base();
    data.switches = [
      { _id: "s1", billingMode: "consumption", status: "active", code: "SW-1" },
      { _id: "s2", billingMode: "consumption", status: "active", code: "SW-2" },
      { _id: "s3", billingMode: "fixed", status: "active", code: "SW-3" },
    ];
    data.readings = [
      { switchId: "s1", year: 2026, month: 10, kwh: 100 },
    ];
    const insights = computeInsights(data, NOW);
    const cov = insights.find((i) => i.id === "operators-missing-readings");
    expect(cov).toBeDefined();
    expect(cov!.title).toContain("1 of 2"); // only consumption switches count
  });

  it("flags stale meters (no reading in 2+ periods)", () => {
    const data = base();
    data.switches = [
      { _id: "s1", billingMode: "consumption", status: "active", code: "SW-1" },
    ];
    data.readings = [{ switchId: "s1", year: 2026, month: 7, kwh: 100 }];
    const insights = computeInsights(data, NOW);
    const stale = insights.find((i) => i.id === "operators-stale-readings");
    expect(stale).toBeDefined();
  });
});

describe("expense insights", () => {
  it("flags month-over-month spike >50%", () => {
    const data = base();
    data.expenses = [
      { date: "2026-09-05", amount: 100_000, status: "paid" },
      { date: "2026-10-05", amount: 200_000, status: "paid" },
    ];
    const insights = computeInsights(data, NOW);
    const spike = insights.find((i) => i.id === "expenses-month-spike");
    expect(spike).toBeDefined();
    expect(spike!.title).toContain("100%");
  });

  it("flags unpaid expenses", () => {
    const data = base();
    data.expenses = [
      { date: "2026-10-01", amount: 50_00, status: "pending" },
      { date: "2026-10-02", amount: 30_00, status: "pending" },
      { date: "2026-10-02", amount: 20_00, status: "pending" },
    ];
    const insights = computeInsights(data, NOW);
    const unpaid = insights.find((i) => i.id === "expenses-unpaid");
    expect(unpaid).toBeDefined();
    expect(unpaid!.title).toContain("100.00");
  });

  it("does not compare expense months across different currencies", () => {
    const data = base();
    data.expenses = [
      { date: "2026-09-05", amount: 100_000, currency: "USD", status: "paid" },
      { date: "2026-10-05", amount: 200_000, currency: "LBP", status: "paid" },
    ];
    expect(computeInsights(data, NOW).find((i) => i.id.startsWith("expenses-month-spike"))).toBeUndefined();
  });

  it("does not combine categories across currencies for concentration", () => {
    const data = base();
    data.expenseCategories = [
      { _id: "fuel", name: "Fuel" },
      { _id: "rent", name: "Rent" },
    ];
    data.expenses = [
      { date: "2026-10-01", amount: 800_000, currency: "USD", categoryId: "fuel" },
      { date: "2026-10-01", amount: 200_000, currency: "LBP", categoryId: "rent" },
    ];
    expect(computeInsights(data, NOW).find((i) => i.id.startsWith("expenses-category-concentration"))).toBeUndefined();
  });

  it("keeps unpaid expense totals and the existing severity threshold currency-scoped", () => {
    const data = base();
    data.expenses = [
      { date: "2026-10-01", amount: 150_000, currency: "USD", status: "pending" },
      { date: "2026-10-01", amount: 150_000, currency: "USD", status: "pending" },
      { date: "2026-10-01", amount: 300_000, currency: "LBP", status: "pending" },
    ];
    const unpaid = computeInsights(data, NOW).find((i) => i.id === "expenses-unpaid");
    expect(unpaid?.severity).toBe("warning");
    expect(unpaid?.title).toContain("USD 3,000.00");
    expect(unpaid?.title).toContain("LBP 3,000.00");
    expect(unpaid?.title).not.toContain("6,000.00");
  });
});

describe("consumption insights", () => {
  it("flags >50% month-over-month drop on a consumption switch", () => {
    const data = base();
    data.switches = [
      { _id: "s1", billingMode: "consumption", status: "active", code: "SW-X" },
    ];
    data.readings = [
      { switchId: "s1", year: 2026, month: 8, kwh: 400 },
      { switchId: "s1", year: 2026, month: 9, kwh: 120 },
    ];
    const insights = computeInsights(data, NOW);
    const drop = insights.find((i) => i.id === "consumption-drops");
    expect(drop).toBeDefined();
    expect(drop!.detail).toContain("SW-X: 400→120");
  });

  it("ignores small switches below the 50 kWh floor", () => {
    const data = base();
    data.switches = [
      { _id: "s1", billingMode: "consumption", status: "active", code: "SW-S" },
    ];
    data.readings = [
      { switchId: "s1", year: 2026, month: 8, kwh: 30 },
      { switchId: "s1", year: 2026, month: 9, kwh: 5 },
    ];
    const insights = computeInsights(data, NOW);
    expect(insights.find((i) => i.id === "consumption-drops")).toBeUndefined();
  });
});

describe("network insights", () => {
  it("flags offline cabinets as critical", () => {
    const data = base();
    data.cabinets = [
      { _id: "c1", status: "offline", name: "Cab 1" },
      { _id: "c2", status: "operational", name: "Cab 2" },
    ];
    const insights = computeInsights(data, NOW);
    const off = insights.find((i) => i.id === "network-offline-cabinets");
    expect(off).toBeDefined();
    expect(off!.severity).toBe("critical");
  });

  it("flags idle cabinets with no attached services", () => {
    const data = base();
    data.cabinets = [
      { _id: "c1", status: "operational", name: "Busy" },
      { _id: "c2", status: "operational", name: "Idle" },
    ];
    data.tvCables = [{ cabinetId: "c1", clientId: "x", status: "active" }];
    const insights = computeInsights(data, NOW);
    const idle = insights.find((i) => i.id === "network-idle-cabinets");
    expect(idle).toBeDefined();
    expect(idle!.detail).toContain("Idle");
  });
});

describe("ordering", () => {
  it("sorts critical before warning before info", () => {
    const data = base();
    data.cabinets = [{ _id: "c1", status: "offline", name: "Cab 1" }]; // critical
    data.payments = [
      { _id: "p1", status: "pending", amount: 10_00, createdAt: NOW - DAY }, // warning
    ];
    const insights = computeInsights(data, NOW);
    const severities = insights.map((i) => i.severity);
    expect(severities.indexOf("critical")).toBeLessThan(severities.indexOf("warning"));
  });
});
