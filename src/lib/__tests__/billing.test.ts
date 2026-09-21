import { describe, expect, it } from "vitest";
import { addMoney, centsToMoney, moneyToCents, mulMoney, roundMoney } from "../billing";
import { computeBillLines } from "../bill-math";
import { MONTHS } from "../months";

const C = centsToMoney;

describe("money helpers", () => {
  it("adds two money values", () => {
    expect(addMoney(C(12345), C(6789))).toEqual(C(19134));
  });

  it("multiplies quantity x unit price", () => {
    // 3 x 1,234.56
    expect(mulMoney(C(123456), 3)).toEqual(C(370368));
  });

  it("rounds half up when multiplying fractional quantities", () => {
    // 0.01 * 0.5 -> 0.01 (half up), 0.01 * 0.4 -> 0.00
    expect(mulMoney(C(1), 0.5)).toEqual(C(1));
    expect(mulMoney(C(1), 0.4)).toEqual(C(0));
    expect(roundMoney(C(5))).toEqual(C(5));
  });

  it("converts through string without float drift", () => {
    expect(moneyToCents("1.10")).toBe(110);
    expect(moneyToCents("19.99")).toBe(1999);
  });
});

describe("computeBillLines", () => {
  it("sums TV cable lines and fixed-fee switch lines", () => {
    const lines = computeBillLines({
      lines: [
        { key: "tv:1", label: "Cable A", unitPrice: C(1000), quantity: 1 },
        { key: "sw:5A", label: "5A", unitPrice: C(500), quantity: 1 },
        { key: "sw:10A", label: "10A", unitPrice: C(800), quantity: 1 },
      ],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
    });
    expect(lines.total).toEqual(C(2300));
  });

  it("computes consumption line when kwh present", () => {
    const lines = computeBillLines({
      lines: [],
      kwh: 120,
      kwhRate: C(50), // 0.50 per kWh
      fixedKwhFee: null,
    });
    expect(lines.kwh).toBe(120);
    expect(lines.total).toEqual(C(6000)); // 120 * 0.50
  });

  it("uses fixed kwh fee when no reading is available", () => {
    const lines = computeBillLines({
      lines: [],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: C(2500),
    });
    expect(lines.total).toEqual(C(2500));
  });

  it("ignores kwh if no rate configured (falls back to fixed fee only)", () => {
    const lines = computeBillLines({
      lines: [],
      kwh: 100,
      kwhRate: null,
      fixedKwhFee: C(1000),
    });
    expect(lines.total).toEqual(C(1000));
  });

  it("prefers consumption over fixed fee when both configured", () => {
    expect(
      computeBillLines({
        lines: [],
        kwh: 10,
        kwhRate: C(50),
        fixedKwhFee: C(999),
      }).total,
    ).toEqual(C(500));
  });
});

describe("months", () => {
  it("has 12 months", () => {
    expect(MONTHS).toHaveLength(12);
  });
});
