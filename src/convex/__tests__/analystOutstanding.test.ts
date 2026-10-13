import { describe, expect, it } from "vitest";
import { buildOverview, type AnalystData } from "../analyst";

describe("AI Analyst financial overview", () => {
  it("reports canonical outstanding from bills and approved payments, not the client cache", () => {
    const data: AnalystData = {
      clients: [
        { _id: "client-a", tenantId: "tenant-a", balanceDue: 99_999 },
        { _id: "client-b", tenantId: "tenant-a", balanceDue: 0 },
      ],
      bills: [
        { _id: "bill-open", clientId: "client-a", tenantId: "tenant-a", status: "open", total: 1_000 },
        { _id: "bill-partial", clientId: "client-a", tenantId: "tenant-a", year: 2026, month: 10, status: "partial", total: 2_000 },
        { _id: "bill-paid", clientId: "client-b", tenantId: "tenant-a", status: "paid", total: 500 },
        { _id: "bill-void", clientId: "client-b", tenantId: "tenant-a", status: "void", total: 900 },
      ],
      payments: [
        { clientId: "client-a", billId: "bill-partial", tenantId: "tenant-a", status: "approved", amount: 750 },
        { clientId: "client-a", billId: "bill-open", tenantId: "tenant-a", status: "pending", amount: 200 },
        { clientId: "client-b", billId: "bill-paid", tenantId: "tenant-a", status: "approved", amount: 500 },
      ],
      cabinets: [],
      tvCables: [],
      switches: [],
      readings: [],
      expenses: [],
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

    expect(overview.money.outstanding).toBe(2_250);
    expect(overview.money.collectedThisMonth).toBe(750);
  });
});
