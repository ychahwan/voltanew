import { describe, expect, it } from "vitest";
import {
  prorateMonthlyFee,
  validateActivationDate,
} from "../service-proration";
import { buildBillDraftLines } from "../bill-draft";

describe("activation date proration", () => {
  it("includes the activation day and uses the actual calendar month", () => {
    expect(prorateMonthlyFee(3000, "2026-04-14", 2026, 4).amount).toBe(1700);
    expect(prorateMonthlyFee(2900, "2028-02-14", 2028, 2).amount).toBe(1600);
    expect(prorateMonthlyFee(3100, "2026-01-31", 2026, 1).amount).toBe(100);
    expect(prorateMonthlyFee(100, "2026-04-30", 2026, 4).amount).toBe(3);
  });
  it("prorates Internet plan fees using the same rule", () => {
    const lines = buildBillDraftLines(
      {
        cables: [],
        switches: [],
        readings: [],
        internet: [
          {
            code: "NET1",
            name: "Standard",
            allowanceGb: 100,
            monthlyPrice: 3000,
            activationDate: "2026-04-14",
          },
        ],
      },
      { defaultCablePrice: 0 },
      { year: 2026, month: 4 },
    );
    expect(lines[0].unitPrice).toBe(1700);
    expect(lines[0].label).toContain("17/30 days");
  });
  it("preserves full months and excludes future activation", () => {
    expect(prorateMonthlyFee(3000, undefined, 2026, 4).amount).toBe(3000);
    expect(prorateMonthlyFee(3000, "2026-03-14", 2026, 4).amount).toBe(3000);
    expect(prorateMonthlyFee(3000, "2026-05-14", 2026, 4).amount).toBe(0);
    expect(() => validateActivationDate("2026-02-30")).toThrow();
  });
  it("prorates TV and both switch fixed fees while preserving measured usage", () => {
    const lines = buildBillDraftLines(
      {
        cables: [{ code: "TV1", activationDate: "2026-04-14" }],
        switches: [
          {
            _id: "s1",
            code: "S1",
            type: "10A",
            billingMode: "consumption",
            activationDate: "2026-04-14",
          },
        ],
        readings: [{ switchId: "s1", kwh: 20 }],
      },
      { defaultCablePrice: 3000, switchFixedCost: 3000, kwhRate: 10 },
      { year: 2026, month: 4 },
    );
    expect(lines.map((line) => line.unitPrice)).toEqual([1700, 1700, 10]);
    const fixed = buildBillDraftLines(
      {
        cables: [],
        switches: [
          {
            _id: "s1",
            code: "S1",
            type: "10A",
            billingMode: "fixed",
            priceMode: "fixed",
            price: 3000,
            activationDate: "2026-04-14",
          },
        ],
        readings: [],
      },
      { defaultCablePrice: 0 },
      { year: 2026, month: 4 },
    );
    expect(fixed[0].unitPrice).toBe(1700);
  });
});
