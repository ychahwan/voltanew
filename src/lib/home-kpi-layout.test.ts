import { describe, expect, it } from "vitest";
import { kpiTrendLayout } from "../../mobile/src/features/home/layout";

describe("home KPI trend layout", () => {
  it("does not reserve space for a trend chart that is unavailable", () => {
    expect(kpiTrendLayout(false)).toEqual({ visible: false, height: 0 });
  });

  it("keeps an available trend compact and visible", () => {
    expect(kpiTrendLayout(true)).toEqual({ visible: true, height: 24 });
  });
});
