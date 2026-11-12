import { describe, expect, it } from "vitest";
import { shouldShowBillPeriodNotice } from "../bill-period-empty-state";

describe("shouldShowBillPeriodNotice", () => {
  it("keeps the search table mounted for an unmatched client query", () => {
    expect(
      shouldShowBillPeriodNotice({
        searchInput: "No such client",
        search: "No such client",
        hasFilters: false,
      }),
    ).toBe(false);
  });

  it("keeps the table mounted when filters produce no bills", () => {
    expect(
      shouldShowBillPeriodNotice({
        searchInput: "",
        search: "",
        hasFilters: true,
      }),
    ).toBe(false);
  });

  it("shows the other-period notice only for an unfiltered empty period", () => {
    expect(
      shouldShowBillPeriodNotice({
        searchInput: "",
        search: "",
        hasFilters: false,
      }),
    ).toBe(true);
  });
});
