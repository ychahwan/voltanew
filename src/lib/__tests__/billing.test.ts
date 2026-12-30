import { describe, expect, it } from "vitest";
import { addMoney, applyPercentMoney, centsToMoney, convertMoney, moneyToCents, mulMoney, roundMoney, sumAmountsInCurrency } from "../billing";
import { billServiceTypeFromLines, computeBillLines as computeBillLinesCore } from "../bill-math";
import { MONTHS } from "../months";

const C = centsToMoney;
type BillInput = Omit<Parameters<typeof computeBillLinesCore>[0], "usdToLbpRate"> & {
  usdToLbpRate?: number;
};
const computeBillLines = (input: BillInput) =>
  computeBillLinesCore({ ...input, usdToLbpRate: input.usdToLbpRate ?? 1 });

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

  it("rejects unsafe cents and non-finite money quantities rather than rounding", () => {
    expect(() => moneyToCents("90071992547409.92")).toThrow(/safe integer/);
    expect(() => centsToMoney(Number.MAX_SAFE_INTEGER + 1)).toThrow(/safe integer/);
    expect(() => addMoney(Number.MAX_SAFE_INTEGER, 1)).toThrow(/safe integer/);
    expect(() => mulMoney(100, Number.POSITIVE_INFINITY)).toThrow(/finite/);
    expect(() => mulMoney(Number.MAX_SAFE_INTEGER, 2)).toThrow(/safe integer/);
  });

  it("applies percentages with exact decimal half-up rounding", () => {
    expect(applyPercentMoney(3335, 10)).toBe(334);
    expect(applyPercentMoney(1, 50)).toBe(1);
    expect(applyPercentMoney(1, 49)).toBe(0);
    expect(applyPercentMoney(12345, 12.5)).toBe(1543);
    expect(applyPercentMoney(12345, 1e-7)).toBe(0);
    const amount = Number.MAX_SAFE_INTEGER - 100;
    const exact = Number((BigInt(amount) * 10n + 50n) / 100n);
    expect(applyPercentMoney(amount, 10)).toBe(exact);
  });

  it("converts bill amounts both ways at the saved USD to LBP rate", () => {
    expect(convertMoney(315_400_000, "LBP", "USD", 89_700)).toBe(3516);
    expect(convertMoney(3516, "USD", "LBP", 89_700)).toBe(315_385_200);
    expect(convertMoney(125, "LBP", "USD", 89_700)).toBe(0);
  });

  it("sums client balances in the selected billing display currency", () => {
    const balances = [
      { currency: "USD", amount: 5_000 },
      { currency: "LBP", amount: 445_000 },
    ];
    expect(sumAmountsInCurrency(balances, "LBP", 89_000)).toBe(445_445_000);
    expect(sumAmountsInCurrency(balances, "USD", 89_000)).toBe(5_005);
  });

  it.each([-1, 100.01, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid percentage %s",
    (percent) => expect(() => applyPercentMoney(100, percent)).toThrow(/between 0 and 100/),
  );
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

  it("rejects consumption conversion that exceeds safe integer cents", () => {
    expect(() => computeBillLines({
      lines: [],
      kwh: Number.MAX_SAFE_INTEGER,
      kwhRate: C(2),
      fixedKwhFee: null,
    })).toThrow(/safe integer/);
  });

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid aggregate kWh input %s before calculating a bill",
    (kwh) => {
      expect(() => computeBillLines({
        lines: [],
        kwh,
        kwhRate: C(50),
        fixedKwhFee: null,
      })).toThrow(/non-negative safe integer kWh/);
    },
  );

  it("rejects malformed negative or non-finite bill quantities", () => {
    for (const quantity of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => computeBillLines({
        lines: [{ key: "sw:meter", label: "Meter", unitPrice: 100, quantity }],
        kwh: null,
        kwhRate: null,
        fixedKwhFee: null,
      })).toThrow(/quantity must be finite and non-negative/);
    }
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

describe("computeBillLines with VAT (TVA)", () => {
  it("adds no VAT line when the rate is absent, null or zero (VAT off)", () => {
    const lines = [
      { key: "tv:1", label: "Cable A", unitPrice: C(1000), quantity: 1 },
    ];
    for (const vatRatePercent of [undefined, null, 0]) {
      const r = computeBillLines({ lines, kwh: null, kwhRate: null, fixedKwhFee: null, vatRatePercent });
      expect(r.lines.some((l) => l.key === "vat")).toBe(false);
      expect(r.vatAmount).toBe(0);
      expect(r.vatRatePercent).toBe(0);
      expect(r.subTotal).toBe(C(1000));
      expect(r.total).toBe(C(1000));
    }
  });

  it("adds a VAT line on the net subtotal when enabled", () => {
    const r = computeBillLines({
      lines: [{ key: "tv:1", label: "Cable A", unitPrice: C(1000), quantity: 2 }],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: 10,
    });
    expect(r.subTotal).toBe(C(2000));
    expect(r.vatAmount).toBe(C(200));
    expect(r.vatRatePercent).toBe(10);
    expect(r.total).toBe(C(2200));
    const vatLine = r.lines.find((l) => l.key === "vat");
    expect(vatLine).toBeDefined();
    expect(vatLine!.amount).toBe(C(200));
    expect(vatLine!.label).toContain("10%");
  });

  it("applies VAT after consumption lines are added", () => {
    const r = computeBillLines({
      lines: [{ key: "tv:1", label: "Cable A", unitPrice: C(500), quantity: 1 }],
      kwh: 100,
      kwhRate: C(50),
      fixedKwhFee: null,
      vatRatePercent: 11,
    });
    // 500 + 100*50 = 5500 net → VAT 605 → 6105
    expect(r.subTotal).toBe(C(5500));
    expect(r.vatAmount).toBe(C(605));
    expect(r.total).toBe(C(6105));
  });

  it("rounds VAT half-up to the cent", () => {
    // 33.35 * 10% = 3.335 → 3.34 (round half up)
    const r = computeBillLines({
      lines: [{ key: "tv:1", label: "Cable A", unitPrice: C(3335), quantity: 1 }],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: 10,
    });
    expect(r.vatAmount).toBe(C(334));
    expect(r.total).toBe(C(3669));
  });

  it("adds no VAT on a zero-amount bill", () => {
    const r = computeBillLines({
      lines: [],
      kwh: null,
      kwhRate: null,
      fixedKwhFee: null,
      vatRatePercent: 10,
    });
    expect(r.vatAmount).toBe(0);
    expect(r.lines.some((l) => l.key === "vat")).toBe(false);
  });

  it("rejects corrupted VAT rates instead of silently billing without tax", () => {
    for (const vatRatePercent of [-1, 100.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => computeBillLines({
        lines: [{ key: "tv:1", label: "Cable A", unitPrice: 100, quantity: 1 }],
        kwh: null,
        kwhRate: null,
        fixedKwhFee: null,
        vatRatePercent,
      })).toThrow(/VAT rate must be between 0 and 100/);
    }
  });
});

describe("billServiceTypeFromLines", () => {
  it("classifies TV-only bills as tv", () => {
    expect(
      billServiceTypeFromLines([
        { key: "tv:CAB-1" },
        { key: "tv:CAB-2" },
        { key: "vat" },
      ]),
    ).toBe("tv");
  });

  it("classifies electricity-only bills as electricity (fixed and consumption)", () => {
    expect(
      billServiceTypeFromLines([
        { key: "sw:5A:fixed" },
        { key: "sw:10A:kwh" },
      ]),
    ).toBe("electricity");
  });

  it("classifies bills with both TV and switch lines as mixed", () => {
    expect(
      billServiceTypeFromLines([{ key: "tv:CAB-1" }, { key: "sw:5A:kwh" }]),
    ).toBe("mixed");
  });

  it("classifies the per-switch fixed-cost line as electricity", () => {
    // The generation engine emits `sw:<code>:fixed-cost` for the tenant-wide
    // fee charged once per active switch — it must count as electricity so
    // the Bills type filter shows such bills correctly.
    expect(
      billServiceTypeFromLines([
        { key: "sw:SW-001:fixed-cost" },
        { key: "sw:SW-001:kwh" },
      ]),
    ).toBe("electricity");
  });

  it.each(["elec:fixed", "elec:consumption"])(
    "classifies legacy aggregate electricity line %s as electricity",
    (key) => {
      expect(billServiceTypeFromLines([{ key }, { key: "vat" }])).toBe(
        "electricity",
      );
    },
  );

  it("classifies legacy aggregate electricity plus TV as mixed", () => {
    expect(
      billServiceTypeFromLines([
        { key: "elec:consumption" },
        { key: "tv:TVC-1" },
      ]),
    ).toBe("mixed");
  });

  it("ignores the vat line when classifying", () => {
    expect(
      billServiceTypeFromLines([{ key: "sw:5A:kwh" }, { key: "vat" }]),
    ).toBe("electricity");
  });

  it("falls back to tv when no recognizable service lines exist", () => {
    expect(billServiceTypeFromLines([{ key: "unknown:legacy" }])).toBe("tv");
    expect(billServiceTypeFromLines([])).toBe("tv");
  });
});

describe("months", () => {
  it("has 12 months", () => {
    expect(MONTHS).toHaveLength(12);
  });
});
