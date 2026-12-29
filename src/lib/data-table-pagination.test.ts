import { describe, expect, it } from "vitest";
import {
  getCursorPageState,
  exactTotalForUnfilteredQuery,
  getNextCursorPageState,
  getPreviousCursorPageState,
  getSelectionForResetKey,
  getNextTablePageAction,
  getRecordPageCount,
  getTableLoadingRowCount,
  updateSelectionForResetKey,
} from "./data-table-pagination";

describe("DataTable resettable selection", () => {
  it("immediately ignores selections from a previous reset context", () => {
    const oldSelection = new Set(["row-a", "row-b"]);
    const state = { resetKey: 0, selected: oldSelection };

    expect(getSelectionForResetKey(state, 1).size).toBe(0);
    expect(updateSelectionForResetKey(state, 1, (current) => new Set(current))).toEqual({
      resetKey: 1,
      selected: new Set(),
    });
  });

  it("preserves current-context keys while applying selection changes", () => {
    const state = { resetKey: 2, selected: new Set(["row-a"]) };

    expect(
      updateSelectionForResetKey(state, 2, (current) => new Set([...current, "row-b"])),
    ).toEqual({
      resetKey: 2,
      selected: new Set(["row-a", "row-b"]),
    });
  });
});

describe("bounded cursor page navigation", () => {
  it.each([
    [2026, 11, "", 25],
    [2025, 12, "", 25],
    [2026, 12, "client-42", 25],
    [2026, 12, "", 10],
  ])("resets Bills to its first page when period, search or size changes (%j)", (...scope) => {
    const state = {
      queryKey: JSON.stringify([2026, 12, "", 25]),
      cursors: [null, "bill-page-2"],
      pageIndex: 1,
    };
    expect(getCursorPageState(state, JSON.stringify(scope))).toEqual({
      queryKey: JSON.stringify(scope),
      cursors: [null],
      pageIndex: 0,
    });
  });

  it("resets cursor history when the query scope changes", () => {
    const state = { queryKey: "tenant-a", cursors: [null, "cursor-a"], pageIndex: 1 };
    expect(getCursorPageState(state, "tenant-b")).toEqual({
      queryKey: "tenant-b",
      cursors: [null],
      pageIndex: 0,
    });
  });

  it("moves backward and branches forward without retaining stale cursors", () => {
    const state = {
      queryKey: "search",
      cursors: [null, "cursor-a", "cursor-b"],
      pageIndex: 2,
    };
    const previous = getPreviousCursorPageState(state, "search");
    expect(previous).toEqual({ ...state, pageIndex: 1 });
    expect(getNextCursorPageState(previous, "search", "cursor-c")).toEqual({
      queryKey: "search",
      cursors: [null, "cursor-a", "cursor-c"],
      pageIndex: 2,
    });
  });
});

describe("loaded record page counts", () => {
  it("counts complete and partial display pages", () => {
    expect(getRecordPageCount(0, 10)).toBe(1);
    expect(getRecordPageCount(10, 10)).toBe(1);
    expect(getRecordPageCount(11, 10)).toBe(2);
  });

  it("fails safely for invalid page sizes", () => {
    expect(getRecordPageCount(50, 0)).toBe(1);
    expect(getRecordPageCount(Number.NaN, 10)).toBe(1);
  });
});

describe("exact table totals", () => {
  it("shows an available aggregate for the unfiltered query", () => {
    expect(exactTotalForUnfilteredQuery(1041, true, false)).toBe(1041);
  });

  it("hides aggregate totals while a query filter is active or unavailable", () => {
    expect(exactTotalForUnfilteredQuery(1041, true, true)).toBeUndefined();
    expect(exactTotalForUnfilteredQuery(1041, false, false)).toBeUndefined();
    expect(exactTotalForUnfilteredQuery(undefined, true, false)).toBeUndefined();
  });
});

describe("DataTable loading layout", () => {
  it("keeps the current page height while a fresh search page is loading", () => {
    expect(getTableLoadingRowCount({
      isLoading: true,
      visibleRows: 0,
      pageSize: 25,
    })).toBe(25);
  });

  it("keeps the previous result height while remote results refresh", () => {
    expect(getTableLoadingRowCount({
      isLoading: true,
      visibleRows: 10,
      pageSize: 25,
    })).toBe(10);
    expect(getTableLoadingRowCount({
      isLoading: true,
      visibleRows: 30,
      pageSize: 25,
    })).toBe(30);
  });

  it("does not render placeholders outside loading", () => {
    expect(getTableLoadingRowCount({
      isLoading: false,
      visibleRows: 25,
      pageSize: 25,
    })).toBe(0);
  });

  it("bounds placeholder count for invalid or excessive page sizes", () => {
    expect(getTableLoadingRowCount({
      isLoading: true,
      visibleRows: 0,
      pageSize: Number.NaN,
    })).toBe(1);
    expect(getTableLoadingRowCount({
      isLoading: true,
      visibleRows: 0,
      pageSize: 500,
    })).toBe(100);
  });
});

describe("DataTable server pagination", () => {
  it("advances through complete local pages before requesting more rows", () => {
    expect(getNextTablePageAction({
      page: 0,
      safePage: 0,
      pageCount: 3,
      pageRowsCount: 10,
      pageSize: 10,
      hasMoreRows: true,
    })).toEqual({ page: 1, loadMore: false });
  });

  it("fills a partial page before advancing so no server rows are skipped", () => {
    expect(getNextTablePageAction({
      page: 2,
      safePage: 2,
      pageCount: 3,
      pageRowsCount: 5,
      pageSize: 10,
      hasMoreRows: true,
    })).toEqual({ page: 2, loadMore: true });
  });

  it("keeps a filtered pending page stable while fetching more matches", () => {
    expect(getNextTablePageAction({
      page: 1,
      safePage: 0,
      pageCount: 1,
      pageRowsCount: 0,
      pageSize: 10,
      hasMoreRows: true,
    })).toEqual({ page: 1, loadMore: true });
  });

  it("does not advance when the final server page is partial", () => {
    expect(getNextTablePageAction({
      page: 2,
      safePage: 2,
      pageCount: 3,
      pageRowsCount: 5,
      pageSize: 10,
      hasMoreRows: false,
    })).toEqual({ page: 2, loadMore: false });
  });
});
