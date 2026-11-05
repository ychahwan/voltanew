import { describe, expect, it } from "vitest";
import { cabinetListInsets, cabinetTabBarInset } from "../../mobile/src/features/cabinet-locations/layout";

describe("cabinet list safe-area layout", () => {
  it("keeps the header below the status bar and rows above the tab bar", () => {
    expect(cabinetListInsets(24, 24)).toEqual({ paddingTop: 40, paddingBottom: 144 });
  });

  it("adapts to short top insets and gesture navigation", () => {
    expect(cabinetListInsets(0, 8)).toEqual({ paddingTop: 16, paddingBottom: 128 });
  });

  it("keeps the list viewport above the floating tab bar", () => {
    expect(cabinetTabBarInset()).toBe(16);
  });
});
