import { describe, expect, it } from "vitest";
import { getHomeLoadingState } from "./loading-state";

const ready = {
  isAdmin: true,
  canViewExpenses: true,
  settingsReady: true,
  activityReady: true,
  previousActivityReady: true,
  collectionTotalsReady: true,
  taskSummaryReady: true,
  overviewReady: true,
  offlinePageReady: true,
  warningPageReady: true,
  expensesReady: true,
};

describe("getHomeLoadingState", () => {
  it("keeps a delayed expense query from blanking already loaded dashboard sections", () => {
    const state = getHomeLoadingState({ ...ready, expensesReady: false });

    expect(state.isLoading).toBe(true);
    expect(state.expensesLoading).toBe(true);
    expect(state.collectionActivityLoading).toBe(false);
    expect(state.collectionTotalsLoading).toBe(false);
    expect(state.taskSummaryLoading).toBe(false);
    expect(state.cabinetSummaryLoading).toBe(false);
  });

  it("does not wait on admin-only queries for a field operator", () => {
    const state = getHomeLoadingState({
      ...ready,
      isAdmin: false,
      canViewExpenses: false,
      settingsReady: false,
      activityReady: false,
      previousActivityReady: false,
      collectionTotalsReady: false,
      expensesReady: false,
    });

    expect(state.collectionActivityLoading).toBe(false);
    expect(state.collectionTotalsLoading).toBe(false);
    expect(state.expensesLoading).toBe(false);
    expect(state.isLoading).toBe(false);
  });
});
