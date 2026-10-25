import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  isPaymentViewNarrowed,
  buildClientIndex,
  clientLabelFromIndex,
  clientCodeFromIndex,
  recordedMatch,
  totalsWithFallback,
  resolveBulkScope,
  type PaymentRow,
} from "../collections-view";

/** Deterministic base row; tests override only what matters. */
function row(overrides: Partial<PaymentRow> = {}): PaymentRow {
  return {
    _id: "p1",
    billId: "b1",
    clientId: "c1",
    collectedBy: "collector-1",
    amount: 1000,
    currency: "USD",
    method: "cash",
    status: "pending",
    createdAt: Date.now(),
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("client index", () => {
  const clients = [
    { _id: "c1", name: "Maria", family: "Karam", code: "CL-001" },
    { _id: "c2", name: "Solo", code: "CL-002" },
  ];

  it("resolves label and code from the index without O(n) scans", () => {
    const idx = buildClientIndex(clients);
    expect(clientLabelFromIndex(idx, "c1")).toBe("Maria Karam");
    expect(clientCodeFromIndex(idx, "c1")).toBe("CL-001");
  });

  it("handles missing family, unknown ids, and undefined lists", () => {
    const idx = buildClientIndex(clients);
    expect(clientLabelFromIndex(idx, "c2")).toBe("Solo");
    expect(clientLabelFromIndex(idx, "zz")).toBe("—");
    expect(clientCodeFromIndex(idx, "zz")).toBe("");
    expect(buildClientIndex(undefined).size).toBe(0);
  });
});

describe("recordedMatch (age buckets)", () => {
  const now = new Date("2026-10-01T12:00:00Z").getTime();
  beforeEach(() => vi.setSystemTime(now));

  it("today = last 24h, boundary at exactly 24h goes to the next bucket", () => {
    const p = row({ createdAt: now - 23 * 3600_000 });
    expect(recordedMatch(p, "today")).toBe(true);
    expect(recordedMatch({ ...p, createdAt: now - 24 * 3600_000 }, "today")).toBe(false);
  });

  it("7d and 30d buckets are cumulative ranges", () => {
    const p = row({ createdAt: now - 5 * 24 * 3600_000 });
    expect(recordedMatch(p, "7d")).toBe(true);
    expect(recordedMatch(p, "today")).toBe(false);
    expect(recordedMatch(p, "30d")).toBe(true);
  });

  it("older than 30 days", () => {
    const p = row({ createdAt: now - 31 * 24 * 3600_000 });
    expect(recordedMatch(p, "older")).toBe(true);
    expect(recordedMatch(p, "30d")).toBe(false);
  });
});

describe("totalsWithFallback", () => {
  const all = [
    { currency: "USD", pending: 100, approved: 200, total: 300 },
    { currency: "LBP", pending: 0, approved: 500, total: 500 },
  ];

  it("keeps all-time currencies, substituting visible values where present", () => {
    const visible = [{ currency: "USD", pending: 10, approved: 20, total: 30 }];
    expect(totalsWithFallback(all, visible)).toEqual([
      { currency: "USD", pending: 10, approved: 20, total: 30 },
      { currency: "LBP", pending: 0, approved: 0, total: 0 },
    ]);
  });

  it("renders zeros (never drops a currency card) when a filter excludes everything", () => {
    expect(totalsWithFallback(all, [])).toEqual([
      { currency: "USD", pending: 0, approved: 0, total: 0 },
      { currency: "LBP", pending: 0, approved: 0, total: 0 },
    ]);
  });

  it("preserves the all-time order (USD first) for stable test selectors", () => {
    const lbpFirst = [all[1], all[0]];
    expect(totalsWithFallback(lbpFirst, []).map((t) => t.currency)).toEqual([
      "LBP",
      "USD",
    ]);
  });
});

describe("payment view scope", () => {
  const base = {
    visibleReady: true,
    visibleCount: 50,
    loadedCount: 50,
    search: "",
    filters: {},
  };

  it("treats server search and server filters as narrowed even when every loaded row is visible", () => {
    expect(isPaymentViewNarrowed({ ...base, search: "CL-00012" })).toBe(true);
    expect(isPaymentViewNarrowed({ ...base, filters: { status: "approved" } })).toBe(true);
    expect(isPaymentViewNarrowed({ ...base, filters: { collector: "user-a" } })).toBe(true);
  });

  it("treats local filtering as narrowed and an unfiltered visible page as unfiltered", () => {
    expect(isPaymentViewNarrowed({ ...base, visibleCount: 12 })).toBe(true);
    expect(isPaymentViewNarrowed({ ...base, visibleReady: false })).toBe(false);
    expect(isPaymentViewNarrowed(base)).toBe(false);
  });
});

describe("resolveBulkScope", () => {
  it("selection wins when visible pending rows are selected", () => {
    expect(resolveBulkScope(2, true)).toBe("selection");
    expect(resolveBulkScope(1, false)).toBe("selection");
  });

  it("filtered when narrowed and nothing visible is selected", () => {
    expect(resolveBulkScope(0, true)).toBe("filtered");
  });

  it("all when nothing is narrowed", () => {
    expect(resolveBulkScope(0, false)).toBe("all");
  });

  it("limits the default bulk scope to loaded rows while older pages remain", () => {
    expect(resolveBulkScope(0, false, true)).toBe("loaded");
    expect(resolveBulkScope(0, true, true)).toBe("filtered");
  });

  it("a selection filtered out of view no longer drives the scope (regression)", () => {
    // Selected rows exist but none remain visible under the active filter.
    expect(resolveBulkScope(0, true)).toBe("filtered");
  });
});
