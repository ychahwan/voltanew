import { describe, expect, it } from "vitest";
import {
  reconcileOverridePayments,
  isSyntheticOfficePayment,
  OFFICE_ADJUSTMENT_NOTE,
  OFFICE_SETTLEMENT_NOTE,
  type PaymentRef,
} from "../overrideReconcile";

const p = (id: string, amount: number): PaymentRef => ({ id, amount });

/** Apply the plan to a working set and return the final approved total. */
function applyPlan(opts: {
  target: number;
  realApproved: PaymentRef[];
  adjustments: PaymentRef[];
  pendings: PaymentRef[];
}) {
  const plan = reconcileOverridePayments(opts);
  const real = [...opts.realApproved];
  const adjustments = opts.adjustments.map((a) => ({ ...a }));
  const pendings = [...opts.pendings];

  for (const id of plan.approveIds) {
    const i = pendings.findIndex((x) => x.id === id);
    real.push(pendings.splice(i, 1)[0]);
  }
  for (const id of plan.rejectIds) {
    const ai = adjustments.findIndex((x) => x.id === id);
    if (ai >= 0) adjustments.splice(ai, 1);
    else {
      const i = pendings.findIndex((x) => x.id === id);
      pendings.splice(i, 1);
    }
  }
  for (const t of plan.trim) {
    const a = adjustments.find((x) => x.id === t.id)!;
    a.amount = t.newAmount;
  }
  if (plan.insertAdjustment > 0) {
    adjustments.push(p("new", plan.insertAdjustment));
  }
  const approvedTotal =
    real.reduce((s, x) => s + x.amount, 0) +
    adjustments.reduce((s, x) => s + x.amount, 0);
  return { plan, approvedTotal };
}

describe("reconcileOverridePayments", () => {
  it("THE BUG: partial override then paid-in-full records only the REMAINING amount", () => {
    // Bill total 100. First override marked 40 collected (adjustment exists).
    // Second override: paid in full → must insert 60, NOT 100.
    const { plan, approvedTotal } = applyPlan({
      target: 100,
      realApproved: [],
      adjustments: [p("adj1", 40)],
      pendings: [],
    });
    expect(plan.insertAdjustment).toBe(60);
    expect(plan.rejectIds).toHaveLength(0);
    expect(approvedTotal).toBe(100); // exactly the bill total
  });

  it("re-override to a LOWER partial trims the existing adjustment", () => {
    // 100 bill, 80 collected before; now office says only 30 was collected.
    const { plan, approvedTotal } = applyPlan({
      target: 30,
      realApproved: [],
      adjustments: [p("adj1", 80)],
      pendings: [],
    });
    // Trim to exactly 30 — no new insertion, nothing left over.
    expect(plan.insertAdjustment).toBe(0);
    expect(plan.trim).toEqual([{ id: "adj1", newAmount: 30 }]);
    expect(approvedTotal).toBe(30);
  });

  it("removes whole excess adjustments before trimming (LIFO)", () => {
    // 100 bill: adj 30 (old) + adj 20 (new). Re-override to 10 → the newest
    // adjustment (20) is rejected whole, the old one is trimmed to 10.
    // NOTE: adjustments are passed newest-first per the planner contract.
    const { plan, approvedTotal } = applyPlan({
      target: 10,
      realApproved: [],
      adjustments: [p("adjNew", 20), p("adjOld", 30)],
      pendings: [],
    });
    expect(plan.rejectIds).toContain("adjNew");
    expect(plan.rejectIds).not.toContain("adjOld");
    expect(plan.trim).toEqual([{ id: "adjOld", newAmount: 10 }]);
    expect(approvedTotal).toBe(10);
  });

  it("never touches real (collector) payments", () => {
    const { plan, approvedTotal } = applyPlan({
      target: 60,
      realApproved: [p("real1", 50)],
      adjustments: [p("adj1", 25)],
      pendings: [],
    });
    expect(plan.rejectIds).not.toContain("real1");
    // 50 real + adjustment trimmed from 25 → 10.
    expect(plan.trim).toEqual([{ id: "adj1", newAmount: 10 }]);
    expect(approvedTotal).toBe(60);
  });

  it("approves fitting pendings and rejects overshooters oldest-first", () => {
    // 100 bill: 20 approved real; pendings 50 (old), 50 (new). Target 100:
    // the first pending fits (70), the second would overshoot → rejected.
    const { plan, approvedTotal } = applyPlan({
      target: 100,
      realApproved: [p("real1", 20)],
      adjustments: [],
      pendings: [p("pendOld", 50), p("pendNew", 50)],
    });
    expect(plan.approveIds).toEqual(["pendOld"]);
    expect(plan.rejectIds).toContain("pendNew");
    expect(plan.insertAdjustment).toBe(30); // top up to 100
    expect(approvedTotal).toBe(100);
  });

  it("pending exactly reaching the target inserts nothing", () => {
    const { plan, approvedTotal } = applyPlan({
      target: 100,
      realApproved: [p("real1", 60)],
      adjustments: [],
      pendings: [p("pend1", 40)],
    });
    expect(plan.approveIds).toEqual(["pend1"]);
    expect(plan.insertAdjustment).toBe(0);
    expect(approvedTotal).toBe(100);
  });

  it("reopening to zero rejects all adjustments and pendings", () => {
    const plan = reconcileOverridePayments({
      target: 0,
      realApproved: [p("real1", 25)], // real payments survive by design
      adjustments: [p("adj1", 40), p("adj2", 35)],
      pendings: [p("pend1", 10)],
    });
    // Pendings settle first (phase 1), then adjustment inventory (phase 2).
    expect(plan.rejectIds).toEqual(["pend1", "adj1", "adj2"]);
    expect(plan.insertAdjustment).toBe(0);
    expect(plan.trim).toHaveLength(0);
  });

  it("already-satisfied target is a no-op", () => {
    const plan = reconcileOverridePayments({
      target: 100,
      realApproved: [p("real1", 70)],
      adjustments: [p("adj1", 30)],
      pendings: [],
    });
    expect(plan.approveIds).toHaveLength(0);
    expect(plan.rejectIds).toHaveLength(0);
    expect(plan.trim).toHaveLength(0);
    expect(plan.insertAdjustment).toBe(0);
  });

  it("fails closed when adjustment history exceeds safe integer cents", () => {
    expect(() =>
      reconcileOverridePayments({
        target: 100,
        realApproved: [],
        adjustments: [
          p("adj1", Number.MAX_SAFE_INTEGER),
          p("adj2", Number.MAX_SAFE_INTEGER),
        ],
        pendings: [],
      }),
    ).toThrow(/Office adjustment history exceeds safe integer cents/);
  });

  it("fails closed for invalid payment amounts before planning transitions", () => {
    expect(() =>
      reconcileOverridePayments({
        target: 100,
        realApproved: [],
        adjustments: [],
        pendings: [p("pending", Number.POSITIVE_INFINITY)],
      }),
    ).toThrow(/Pending payment history contains an invalid amount/);
  });

  it("treats an adjustment-like note without the exact marker as real money", () => {
    // A collector writing "office adjustment (partial)" themselves must NOT
    // have their real payment confiscated by the machinery — only the exact
    // reserved notes are synthetic.
    expect(isSyntheticOfficePayment("Office adjustment")).toBe(true);
    expect(isSyntheticOfficePayment("Office settlement")).toBe(true);
    expect(isSyntheticOfficePayment("office adjustment")).toBe(false);
    expect(isSyntheticOfficePayment("Office adjustment (partial)" as string)).toBe(false);
    expect(isSyntheticOfficePayment(undefined)).toBe(false);
    expect(OFFICE_ADJUSTMENT_NOTE).not.toBe(OFFICE_SETTLEMENT_NOTE);
  });
});
