import { describe, expect, it } from "vitest";
import { aggregatePaymentsByBill, computeBillLines as computeBillLinesCore } from "../bill-math";
import { addMoney, moneyToCents, formatMoney } from "../billing";
import { periodLabel, parseMoneyToCents, fmtMoney } from "../format";

type BillInput = Omit<Parameters<typeof computeBillLinesCore>[0], "usdToLbpRate"> & {
  usdToLbpRate?: number;
};
const computeBillLines = (input: BillInput) =>
  computeBillLinesCore({ ...input, usdToLbpRate: input.usdToLbpRate ?? 1 });

describe("bill line aggregation edge cases", () => {
  it("keeps source prices and snapshots both bill currencies at the saved rate", () => {
    const result = computeBillLines({
      lines: [
        { key: "tv:1", label: "Cable", unitPrice: 500, quantity: 1, currency: "USD" },
        { key: "sw:1:fixed", label: "Electricity", unitPrice: 315_400_000, quantity: 1, currency: "LBP" },
      ],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      usdToLbpRate: 89_700,
    });
    expect(result.lines[0]).toMatchObject({
      sourceCurrency: "USD",
      amount: 44_850_000,
      amountUsd: 500,
    });
    expect(result.total).toBe(360_250_000);
    expect(result.totalUsd).toBe(4016);
  });

  it("rejects invalid or overflowing payment totals used to derive bill balances", () => {
    expect(() => aggregatePaymentsByBill([
      { billId: "b1", amount: 1.5, status: "approved" },
    ])).toThrow(/safe integer cents/);
    expect(() => aggregatePaymentsByBill([
      { billId: "b1", amount: Number.MAX_SAFE_INTEGER, status: "approved" },
      { billId: "b1", amount: 1, status: "approved" },
    ])).toThrow(/exceeds safe integer cents/);
    expect(() => aggregatePaymentsByBill([
      { billId: "b1", amount: Number.MAX_SAFE_INTEGER, status: "approved" },
      { billId: "b1", amount: 1, status: "pending" },
    ])).toThrow(/Combined payment total/);
  });

  it("handles a client with no services (empty bill)", () => {
    const result = computeBillLines({
      lines: [],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
    });
    expect(result.total).toBe(0);
    expect(result.lines).toHaveLength(0);
    expect(result.kwh).toBeNull();
  });

  it("computes zero total when kwhRate is 0", () => {
    const result = computeBillLines({
      lines: [],
      kwh: 500,
      kwhRate: 0,
      fixedKwhFee: null,
    });
    expect(result.total).toBe(0);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].label).toContain("500 kWh");
  });

  it("does not add fixed fee when consumption mode has a reading and rate is 0", () => {
    const result = computeBillLines({
      lines: [],
      kwh: 100,
      kwhRate: 0,
      fixedKwhFee: 999,
    });
    expect(result.total).toBe(0);
  });

  it("sums mixed TV cables, fixed switches, and consumption", () => {
    const result = computeBillLines({
      lines: [
        { key: "tv:TVC-001", label: "TV cable TVC-001", unitPrice: 500, quantity: 1 },
        { key: "tv:TVC-002", label: "TV cable TVC-002", unitPrice: 700, quantity: 1 },
        { key: "sw:SW-001:fixed", label: "Electricity SW-001 (10A)", unitPrice: 300, quantity: 1 },
      ],
      kwh: 42,
      kwhRate: 10,
      fixedKwhFee: 300,
    });
    // 500 + 700 + 300 + 420 = 1920
    expect(result.total).toBe(1920);
    expect(result.lines).toHaveLength(4);
  });

  it("ignores consumption entirely when only fixedKwhFee is set", () => {
    const result = computeBillLines({
      lines: [],
      kwh: 999,
      kwhRate: null,
      fixedKwhFee: 250,
    });
    expect(result.total).toBe(250);
    expect(result.kwh).toBeNull();
  });

  it("uses per-cable price override over the default", () => {
    const result = computeBillLines({
      lines: [{ key: "tv:X", label: "TV cable X", unitPrice: 700, quantity: 1 }],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
    });
    expect(result.total).toBe(700);
  });
});

describe("money helpers — collection/reconciliation edge cases", () => {
  it("adds money across many collections without float drift", () => {
    // 0.01 x 1000 additions
    let total = 0;
    for (let i = 0; i < 1000; i++) {
      total = addMoney(total, moneyToCents("0.01"));
    }
    expect(total).toBe(1000); // exactly 10.00, not 999.999...
  });

  it("formats USD with two decimals", () => {
    expect(formatMoney(1234, "USD")).toBe("12.34 USD");
    expect(formatMoney(5, "USD")).toBe("0.05 USD");
    expect(formatMoney(0, "USD")).toBe("0.00 USD");
  });

  it("formats LBP without decimals", () => {
    expect(formatMoney(123456, "LBP")).toBe("1,235 LBP");
    expect(formatMoney(100000, "LBP")).toBe("1,000 LBP");
  });
});

describe("frontend format helpers", () => {
  it("fmtMoney matches formatMoney output", () => {
    expect(fmtMoney(1234, "USD")).toBe(formatMoney(1234, "USD"));
  });

  it("parseMoneyToCents is the inverse of cents/100 display", () => {
    expect(parseMoneyToCents("19.99")).toBe(1999);
    expect(parseMoneyToCents("0.05")).toBe(5);
    expect(parseMoneyToCents("100")).toBe(10000);
    expect(() => parseMoneyToCents("1.999")).toThrow();
    expect(() => parseMoneyToCents("-5")).toThrow();
    expect(() => parseMoneyToCents("abc")).toThrow();
    expect(() => parseMoneyToCents("90071992547409.92")).toThrow(/too large/);
  });

  it("periodLabel renders month names", () => {
    expect(periodLabel(2026, 1)).toBe("January 2026");
    expect(periodLabel(2026, 12)).toBe("December 2026");
  });
});
