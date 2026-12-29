import { expect, it } from "vitest";
import { internetPlanForMonth } from "../internet-plan";

it("resolves original, intervening and future plans independently of history order", () => {
  const cable = {
    planId: "100GB",
    planAssignments: [
      { effectiveMonth: "2027-03", planId: "300GB" },
      { effectiveMonth: "2027-02", planId: "200GB" },
    ],
  };
  expect(internetPlanForMonth(cable, "2027-01")).toBe("100GB");
  expect(internetPlanForMonth(cable, "2027-02")).toBe("200GB");
  expect(internetPlanForMonth(cable, "2027-04")).toBe("300GB");
  expect(internetPlanForMonth({ planId: "legacy" }, "2027-01")).toBe("legacy");
});
