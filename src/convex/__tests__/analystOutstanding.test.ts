import { describe, expect, it } from "vitest";
import { buildOverview, type AnalystData } from "../analyst";

describe("AI Analyst financial overview", () => {
  it("reports canonical outstanding by currency from bills and approved payments, not the client cache", () => {
    const data: AnalystData = {
      clients: [
        { _id: "client-a", tenantId: "tenant-a", balanceDue: 99_999 },
        { _id: "client-b", tenantId: "tenant-a", balanceDue: 0 },
      ],
      bills: [
        { _id: "bill-open", clientId: "client-a", tenantId: "tenant-a", currency: "USD", year: 2026, month: 10, dueDate: new Date("2026-10-01T00:00:00Z").getTime(), status: "open", total: 1_000 },
        { _id: "bill-partial", clientId: "client-a", tenantId: "tenant-a", currency: "USD", year: 2026, month: 10, dueDate: new Date("2026-10-01T00:00:00Z").getTime(), status: "partial", total: 2_000 },
        { _id: "bill-paid", clientId: "client-b", tenantId: "tenant-a", currency: "USD", status: "paid", total: 500 },
        { _id: "bill-void", clientId: "client-b", tenantId: "tenant-a", currency: "USD", status: "void", total: 900 },
        { _id: "bill-lbp", clientId: "client-a", tenantId: "tenant-a", currency: "LBP", year: 2026, month: 9, status: "partial", total: 200 },
      ],
      payments: [
        { clientId: "client-a", billId: "bill-partial", tenantId: "tenant-a", currency: "USD", status: "approved", amount: 750 },
        { clientId: "client-a", billId: "bill-open", tenantId: "tenant-a", currency: "USD", status: "pending", amount: 200 },
        { clientId: "client-b", billId: "bill-paid", tenantId: "tenant-a", currency: "USD", status: "approved", amount: 500 },
        { clientId: "client-a", billId: "bill-lbp", tenantId: "tenant-a", currency: "LBP", status: "approved", amount: 50 },
      ],
      cabinets: [],
      tvCables: [],
      switches: [],
      readings: [],
      expenses: [{ amount: 90, currency: "LBP", date: "2026-10-03" }],
      expenseCategories: [],
      users: [],
      tasks: [],
      zoneStaffAssignments: [],
    };

    const overview = buildOverview(
      data,
      { name: "Example", currency: "USD" },
      new Date("2026-10-12T12:00:00Z").getTime(),
      "tenant-a",
    );

    expect(overview.money.outstandingByCurrency).toEqual([
      { currency: "LBP", amount: 150 },
      { currency: "USD", amount: 2_250 },
    ]);
    expect(overview.money.collectedThisMonthByCurrency).toEqual([{ currency: "USD", amount: 750 }]);
    expect(overview.money.collectedAllTimeByCurrency).toEqual([
      { currency: "LBP", amount: 50 },
      { currency: "USD", amount: 1_250 },
    ]);
    expect(overview.money.expensesThisMonthByCurrency).toEqual([{ currency: "LBP", amount: 90 }]);
    expect(overview.money.overdueCount).toBe(2);
    expect(overview.money.overdueByCurrency).toEqual([{ currency: "USD", amount: 2_250 }]);

    const inconsistentPaymentData = {
      ...data,
      payments: [...data.payments, {
        clientId: "client-a",
        billId: "bill-open",
        tenantId: "tenant-a",
        currency: "LBP",
        status: "approved",
        amount: 1,
      }],
    };
    expect(() => buildOverview(
      inconsistentPaymentData,
      { name: "Example", currency: "USD" },
      new Date("2026-10-12T12:00:00Z").getTime(),
      "tenant-a",
    )).toThrow(/payment is inconsistent with its bill/);
  });
});
