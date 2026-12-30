import { describe, expect, it } from "vitest";
import {
  billFilterStatus,
  isBillAwaitingApproval,
  isBillUncollected,
  billDisplayState,
  isBillOverdueLike,
  overdueAgeBucket,
  summarizeOverdueAgeing,
  BILL_DISPLAY_STATE_LABEL,
  BILL_DISPLAY_STATE_STYLE,
  type BillLike,
} from "../bill-status";

const DAY = 86_400_000;

const bill = (over: Partial<BillLike> = {}): BillLike => ({
  status: "open",
  total: 2100,
  dueDate: Date.now() + 7 * DAY,
  paidAmount: 0,
  pendingAmount: 0,
  ...over,
});

describe("billDisplayState (six-state model)", () => {
  it("Due: nothing has been paid or submitted", () => {
    expect(billDisplayState(bill())).toBe("due");
  });

  it("Due: pending payments exist but do not cover the total", () => {
    expect(billDisplayState(bill({ pendingAmount: 500 }))).toBe("due");
  });

  it("Partially paid: approved money with balance remaining", () => {
    expect(billDisplayState(bill({ paidAmount: 500 }))).toBe("partially_paid");
  });

  it("Partially paid: approved money and pending money, balance remains", () => {
    expect(
      billDisplayState(bill({ paidAmount: 500, pendingAmount: 700 })),
    ).toBe("partially_paid");
  });

  it("Payment pending: full total reserved by pending collections", () => {
    expect(billDisplayState(bill({ pendingAmount: 2100 }))).toBe("payment_pending");
  });

  it("Payment pending: approved + pending together reserve the full total", () => {
    expect(
      billDisplayState(bill({ paidAmount: 1600, pendingAmount: 500 })),
    ).toBe("payment_pending");
  });

  it("Payment pending: approved covers total but row not yet flipped to paid (old Settling race)", () => {
    expect(billDisplayState(bill({ paidAmount: 2100 }))).toBe("payment_pending");
  });

  it("Paid: bill row is closed", () => {
    expect(billDisplayState(bill({ status: "paid", paidAmount: 2100 }))).toBe("paid");
  });

  it("Cancelled: voided bill", () => {
    expect(billDisplayState(bill({ status: "void" }))).toBe("cancelled");
  });

  it("Overdue: balance remains and due date passed — wins over Due/Partially paid", () => {
    const past = Date.now() - DAY;
    expect(billDisplayState(bill({ dueDate: past }))).toBe("overdue");
    expect(
      billDisplayState(bill({ dueDate: past, paidAmount: 500 })),
    ).toBe("overdue");
  });

  it("Overdue never applies to paid/cancelled bills", () => {
    const past = Date.now() - DAY;
    expect(
      billDisplayState(bill({ status: "paid", paidAmount: 2100, dueDate: past })),
    ).toBe("paid");
    expect(billDisplayState(bill({ status: "void", dueDate: past }))).toBe("cancelled");
  });

  it("Overdue respects a zero dueAmount (nothing left to pay)", () => {
    const past = Date.now() - DAY;
    expect(
      billDisplayState(bill({ dueDate: past, dueAmount: 0, paidAmount: 2100 })),
    ).toBe("payment_pending");
  });

  it("every state has a label and badge style", () => {
    const states = ["due", "partially_paid", "payment_pending", "paid", "overdue", "cancelled"] as const;
    for (const s of states) {
      expect(BILL_DISPLAY_STATE_LABEL[s]).toBeTruthy();
      expect(BILL_DISPLAY_STATE_STYLE[s]).toBeTruthy();
    }
  });
});

describe("isBillOverdueLike", () => {
  it("ignores paid and void bills", () => {
    const past = Date.now() - DAY;
    expect(isBillOverdueLike(bill({ status: "paid", paidAmount: 2100, dueDate: past }))).toBe(false);
    expect(isBillOverdueLike(bill({ status: "void", dueDate: past }))).toBe(false);
  });

  it("requires a remaining balance", () => {
    const past = Date.now() - DAY;
    expect(isBillOverdueLike(bill({ dueDate: past }))).toBe(true);
    expect(isBillOverdueLike(bill({ dueDate: past, dueAmount: 0, paidAmount: 2100 }))).toBe(false);
  });
});

describe("overdueAgeBucket", () => {
  /** Due date `days` days from now (negative = past). */
  const dueIn = (days: number) => Date.now() + days * DAY;

  it("returns null for future or missing due dates (not overdue)", () => {
    expect(overdueAgeBucket(undefined)).toBeNull();
    expect(overdueAgeBucket(dueIn(0.5))).toBeNull();
    expect(overdueAgeBucket(dueIn(7))).toBeNull();
  });

  it("buckets 1–7, 8–30, 31–60 and 60+ days past due", () => {
    expect(overdueAgeBucket(dueIn(-0.5))).toBe("d7");
    expect(overdueAgeBucket(dueIn(-1))).toBe("d7");
    expect(overdueAgeBucket(dueIn(-7))).toBe("d7");
    expect(overdueAgeBucket(dueIn(-8))).toBe("d30");
    expect(overdueAgeBucket(dueIn(-30))).toBe("d30");
    expect(overdueAgeBucket(dueIn(-31))).toBe("d60");
    expect(overdueAgeBucket(dueIn(-60))).toBe("d60");
    expect(overdueAgeBucket(dueIn(-61))).toBe("d60p");
    expect(overdueAgeBucket(dueIn(-365))).toBe("d60p");
  });

  it("is consistent with isBillOverdueLike (same overdue definition)", () => {
    const past = Date.now() - 10 * DAY;
    const b = bill({ dueDate: past });
    expect(overdueAgeBucket(b.dueDate) !== null).toBe(isBillOverdueLike(b));
  });
});

describe("summarizeOverdueAgeing", () => {
  it("aggregates count and amount per bucket, freshest first", () => {
    const now = Date.now();
    const res = summarizeOverdueAgeing(
      [
        bill({ total: 1000, dueDate: now - 2 * DAY }), // d7
        bill({ total: 2000, dueDate: now - 5 * DAY, paidAmount: 500 }), // d7, due 1500
        bill({ total: 4000, dueDate: now - 15 * DAY }), // d30
        bill({ total: 8000, dueDate: now - 45 * DAY }), // d60
        bill({ total: 16000, dueDate: now - 90 * DAY }), // d60p
      ],
      now,
    );
    expect(res.count).toBe(5);
    expect(res.amount).toBe(1000 + 1500 + 4000 + 8000 + 16000);
    expect(res.buckets.map((b) => b.bucket)).toEqual(["d7", "d30", "d60", "d60p"]);
    const d7 = res.buckets[0];
    expect(d7.count).toBe(2);
    expect(d7.amount).toBe(1000 + 1500); // only the remaining due counts
  });

  it("ignores paid, void and not-yet-due bills", () => {
    const now = Date.now();
    const res = summarizeOverdueAgeing(
      [
        bill({ status: "paid", paidAmount: 2100, dueDate: now - DAY }),
        bill({ status: "void", dueDate: now - DAY }),
        bill({ status: "partial", paidAmount: 2100, dueDate: now - DAY }),
        bill({ dueDate: now + DAY }),
        bill({ dueDate: now - DAY }),
      ],
      now,
    );
    expect(res.count).toBe(1);
    expect(res.buckets).toHaveLength(1);
    expect(res.buckets[0].bucket).toBe("d7");
  });

  it("returns empty totals for no overdue bills", () => {
    const res = summarizeOverdueAgeing([], Date.now());
    expect(res.count).toBe(0);
    expect(res.amount).toBe(0);
    expect(res.buckets).toEqual([]);
  });
});

describe("billFilterStatus (stored lifecycle, overdue-agnostic)", () => {
  const past = Date.now() - 10 * 86_400_000;
  it("keeps a partially paid overdue bill under Partially paid", () => {
    expect(
      billFilterStatus({ status: "partial", total: 100, paidAmount: 40, dueDate: past }),
    ).toBe("partially_paid");
  });
  it("classifies an untouched overdue bill as Due", () => {
    expect(billFilterStatus({ status: "open", total: 100, dueDate: past })).toBe("due");
  });
  it("maps terminal states", () => {
    expect(billFilterStatus({ status: "paid", total: 100 })).toBe("paid");
    expect(billFilterStatus({ status: "void", total: 100 })).toBe("cancelled");
  });
});

describe("isBillAwaitingApproval", () => {
  it("flags any unsettled bill with pending collections", () => {
    expect(isBillAwaitingApproval({ status: "open", total: 100, pendingAmount: 10 })).toBe(true);
    expect(isBillAwaitingApproval({ status: "open", total: 100 })).toBe(false);
    expect(isBillAwaitingApproval({ status: "paid", total: 100, pendingAmount: 10 })).toBe(false);
  });
});

describe("isBillUncollected", () => {
  it("includes untouched due bills", () => {
    expect(isBillUncollected({ status: "open", total: 100 })).toBe(true);
  });

  it("includes partially paid bills", () => {
    expect(isBillUncollected({ status: "partial", total: 100, paidAmount: 40 })).toBe(true);
  });

  it("includes overdue due and partially paid bills", () => {
    const past = Date.now() - 10 * DAY;
    expect(isBillUncollected({ status: "open", total: 100, dueDate: past })).toBe(true);
    expect(
      isBillUncollected({ status: "partial", total: 100, paidAmount: 40, dueDate: past }),
    ).toBe(true);
  });

  it("excludes paid, void, and bills with pending collections", () => {
    expect(isBillUncollected({ status: "paid", total: 100 })).toBe(false);
    expect(isBillUncollected({ status: "void", total: 100 })).toBe(false);
    expect(isBillUncollected({ status: "open", total: 100, pendingAmount: 10 })).toBe(false);
    expect(
      isBillUncollected({ status: "partial", total: 100, paidAmount: 40, pendingAmount: 10 }),
    ).toBe(false);
  });
});
