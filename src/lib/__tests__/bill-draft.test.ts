import { describe, expect, it } from "vitest";
import { buildBillDraftLines, type ClientServices } from "../bill-draft";
import { aggregatePaymentsByBill, computeBillLines } from "../bill-math";

const baseSettings = {
  defaultCablePrice: 500,
  kwhRate: 100,
  switchFixedCost: 0,
  switchTypes: [
    { label: "10A", capacity: 10, kind: "mono" as const, fixedCost: 1500 },
    { label: "30A-3Φ", capacity: 30, kind: "triphase" as const, fixedCost: 4000 },
  ],
};

const services = (over: Partial<ClientServices> = {}): ClientServices => ({
  cables: [],
  switches: [],
  readings: [],
  ...over,
});

describe("buildBillDraftLines", () => {
  it("produces no lines for a client with no services", () => {
    expect(buildBillDraftLines(services(), baseSettings)).toEqual([]);
  });

  it("bills an active cable at the settings default price", () => {
    const lines = buildBillDraftLines(
      services({ cables: [{ code: "TVC-1", status: "active" } as never] }),
      baseSettings,
    );
    expect(lines).toEqual([
      { key: "tv:TVC-1", label: "TV cable TVC-1", unitPrice: 500, quantity: 1, currency: "USD" },
    ]);
  });

  it("applies fixed and percent price modes on cables", () => {
    const lines = buildBillDraftLines(
      services({
        cables: [
          { code: "TVC-F", priceMode: "fixed", price: 700, status: "active" } as never,
          { code: "TVC-P", priceMode: "percent", percentOf: 120, status: "active" } as never,
        ],
      }),
      baseSettings,
    );
    expect(lines.map((l) => l.unitPrice)).toEqual([700, 600]);
    expect(lines[1].label).toBe("TV cable TVC-P (120% fee)");
  });

  it("uses the Internet plan's own currency for billing", () => {
    const lines = buildBillDraftLines(
      services({
        internet: [
          { code: "NET-USD", activationDate: "2026-01-01", name: "USD plan", allowanceGb: 50, monthlyPrice: 2500, currency: "USD" },
          { code: "NET-LBP", activationDate: "2026-01-01", name: "LBP plan", allowanceGb: 100, monthlyPrice: 3500, currency: "LBP" },
        ],
      }),
      baseSettings,
      { year: 2026, month: 1 },
    );
    expect(lines.map((line) => [line.key, line.unitPrice, line.currency])).toEqual([
      ["internet:NET-USD", 2500, "USD"],
      ["internet:NET-LBP", 3500, "LBP"],
    ]);
  });

  it("skips waived services but keeps billable siblings", () => {
    const lines = buildBillDraftLines(
      services({
        cables: [
          { code: "TVC-W", waived: true, status: "active" } as never,
          { code: "TVC-K", status: "active" } as never,
        ],
      }),
      baseSettings,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].key).toBe("tv:TVC-K");
  });

  it("bills a fixed-mode switch from the dynamic catalog price", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          {
            _id: "sw1",
            code: "SW-1",
            type: "10A",
            billingMode: "fixed",
            status: "active",
          } as never,
        ],
      }),
      baseSettings,
    );
    expect(lines).toEqual([
      { key: "sw:SW-1:fixed", label: "Electricity SW-1 (10A)", unitPrice: 1500, quantity: 1, currency: "LBP" },
    ]);
  });

  it("bills 0 when a switch type is missing from the catalog (no legacy pricing)", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          {
            _id: "sw1",
            code: "SW-X",
            type: "40A",
            billingMode: "fixed",
            status: "active",
          } as never,
        ],
      }),
      baseSettings,
    );
    expect(lines[0].unitPrice).toBe(0);
  });

  it("adds the type fixed charge and reading-based usage for consumption switches", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          {
            _id: "sw1",
            code: "SW-C",
            type: "10A",
            billingMode: "consumption",
            status: "active",
          } as never,
        ],
        readings: [{ switchId: "sw1", kwh: 120 }],
      }),
      baseSettings,
    );
    expect(lines).toEqual([
      {
        key: "sw:SW-C:type-fixed-cost",
        label: "Switch SW-C fixed cost (10A)",
        unitPrice: 1500,
        quantity: 1,
        currency: "LBP",
      },
      {
        key: "sw:SW-C:kwh",
        label: "Electricity SW-C (120 kWh)",
        unitPrice: 100,
        quantity: 120,
        currency: "LBP",
      },
    ]);
  });

  it("bills a consumption switch type's monthly fixed charge without a reading", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          {
            _id: "sw1",
            code: "SW-N",
            type: "10A",
            billingMode: "consumption",
            status: "active",
          } as never,
        ],
      }),
      baseSettings,
    );
    expect(lines).toEqual([
      {
        key: "sw:SW-N:type-fixed-cost",
        label: "Switch SW-N fixed cost (10A)",
        unitPrice: 1500,
        quantity: 1,
        currency: "LBP",
      },
    ]);
  });

  it("adds the tenant-wide per-switch fixed cost once per switch when enabled", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          { _id: "s1", code: "SW-A", type: "10A", billingMode: "fixed", status: "active" } as never,
          { _id: "s2", code: "SW-B", type: "10A", billingMode: "fixed", status: "active" } as never,
        ],
      }),
      { ...baseSettings, switchFixedCost: 250 },
    );
    const fixedCosts = lines.filter((l) => l.key.endsWith(":fixed-cost"));
    expect(fixedCosts).toHaveLength(2);
    expect(fixedCosts.every((l) => l.unitPrice === 250)).toBe(true);
  });

  it("lets a per-switch percent override scale the kWh rate", () => {
    const lines = buildBillDraftLines(
      services({
        switches: [
          {
            _id: "s1",
            code: "SW-P",
            type: "10A",
            billingMode: "consumption",
            priceMode: "percent",
            percentOf: 50,
            status: "active",
          } as never,
        ],
        readings: [{ switchId: "s1", kwh: 10 }],
      }),
      baseSettings,
    );
    expect(lines.find((line) => line.key.endsWith(":kwh"))?.unitPrice).toBe(50);
  });

  it("composes a full mixed bill whose total passes through computeBillLines", () => {
    const lines = buildBillDraftLines(
      services({
        cables: [{ code: "TVC-1", status: "active" } as never],
        switches: [
          { _id: "s1", code: "SW-1", type: "30A-3Φ", billingMode: "fixed", status: "active" } as never,
        ],
        readings: [],
      }),
      baseSettings,
    );
    const computed = computeBillLines({
      lines,
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: 10,
      usdToLbpRate: 1,
    });
    // 500 cable + 4000 switch = 4500 net; VAT 10% → 450; total 4950.
    expect(computed.subTotal).toBe(4500);
    expect(computed.total).toBe(4950);
  });
});

describe("aggregatePaymentsByBill", () => {
  it("sums approved and pending totals per bill", () => {
    const byBill = aggregatePaymentsByBill([
      { billId: "b1", amount: 500, status: "approved" },
      { billId: "b1", amount: 300, status: "approved" },
      { billId: "b1", amount: 200, status: "pending" },
      { billId: "b2", amount: 1000, status: "pending" },
    ]);
    expect(byBill.get("b1")).toEqual({ paidAmount: 800, pendingAmount: 200 });
    expect(byBill.get("b2")).toEqual({ paidAmount: 0, pendingAmount: 1000 });
  });

  it("ignores rejected and unknown statuses", () => {
    const byBill = aggregatePaymentsByBill([
      { billId: "b1", amount: 500, status: "rejected" },
      { billId: "b1", amount: 250, status: "approved" },
    ]);
    expect(byBill.get("b1")).toEqual({ paidAmount: 250, pendingAmount: 0 });
  });

  it("returns an empty map for no payments and never shares accumulator objects", () => {
    expect(aggregatePaymentsByBill([]).size).toBe(0);
    const byBill = aggregatePaymentsByBill([
      { billId: "b1", amount: 100, status: "approved" },
      { billId: "b2", amount: 100, status: "approved" },
    ]);
    expect(byBill.get("b1")).not.toBe(byBill.get("b2"));
  });
});
