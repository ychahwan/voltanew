export interface HomeQueryReadiness {
  isAdmin: boolean;
  canViewExpenses: boolean;
  settingsReady: boolean;
  activityReady: boolean;
  previousActivityReady: boolean;
  collectionTotalsReady: boolean;
  taskSummaryReady: boolean;
  overviewReady: boolean;
  offlinePageReady: boolean;
  warningPageReady: boolean;
  expensesReady: boolean;
}

export function getHomeLoadingState(query: HomeQueryReadiness) {
  const collectionActivityLoading = query.isAdmin &&
    (!query.activityReady || !query.previousActivityReady);
  const collectionTotalsLoading = query.isAdmin && !query.collectionTotalsReady;
  const expensesLoading = query.canViewExpenses && !query.expensesReady;
  const taskSummaryLoading = !query.taskSummaryReady;
  const cabinetSummaryLoading = !query.overviewReady ||
    (query.isAdmin && (!query.offlinePageReady || !query.warningPageReady));

  return {
    collectionActivityLoading,
    collectionTotalsLoading,
    expensesLoading,
    taskSummaryLoading,
    cabinetSummaryLoading,
    isLoading: collectionActivityLoading || collectionTotalsLoading ||
      expensesLoading || taskSummaryLoading || cabinetSummaryLoading ||
      (query.isAdmin && !query.settingsReady),
  };
}
