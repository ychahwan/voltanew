import { describe, expect, it } from "vitest";
import { formatBillBalance, parseAmountToCents } from "../../../mobile/src/lib/money";

describe("mobile outstanding bill display", () => {
  it("keeps different currencies separate", () => {
    expect(formatBillBalance([
      { dueAmount: 12_50, currency: "USD" },
      { dueAmount: 30_00, currency: "LBP" },
      { dueAmount: 7_50, currency: "USD" },
    ])).toBe("$20 · £30");
  });

  it("ignores settled bills and retains the empty-state display", () => {
    expect(formatBillBalance([{ dueAmount: 0, currency: "LBP" }])).toBe("$0");
    expect(formatBillBalance([])).toBe("$0");
  });
});

describe("mobile payment amount parsing", () => {
  it("rejects amounts that cannot be represented as safe integer cents", () => {
    expect(parseAmountToCents("90071992547409.92")).toBeNull();
    expect(parseAmountToCents("12.50")).toBe(1250);
  });
});
