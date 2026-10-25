export interface NextTablePageInput {
  page: number;
  safePage: number;
  pageCount: number;
  pageRowsCount: number;
  pageSize: number;
  hasMoreRows: boolean;
}

export interface NextTablePageAction {
  page: number;
  loadMore: boolean;
}

export interface ResettableSelection {
  resetKey: number;
  selected: ReadonlySet<string>;
}

export interface CursorPageState {
  queryKey: string;
  cursors: Array<string | null>;
  pageIndex: number;
}

/** A workspace aggregate is an exact table total only for an unfiltered query. */
export function exactTotalForUnfilteredQuery(
  count: number | undefined,
  available: boolean | undefined,
  hasActiveFilters: boolean,
): number | undefined {
  return available === true && count !== undefined && !hasActiveFilters
    ? count
    : undefined;
}

/** Reset cursor history synchronously when filters or workspace change. */
export function getCursorPageState(
  state: CursorPageState,
  queryKey: string,
): CursorPageState {
  return state.queryKey === queryKey
    ? state
    : { queryKey, cursors: [null], pageIndex: 0 };
}

export function getNextCursorPageState(
  state: CursorPageState,
  queryKey: string,
  nextCursor: string,
): CursorPageState {
  const current = getCursorPageState(state, queryKey);
  return {
    queryKey,
    cursors: [...current.cursors.slice(0, current.pageIndex + 1), nextCursor],
    pageIndex: current.pageIndex + 1,
  };
}

export function getPreviousCursorPageState(
  state: CursorPageState,
  queryKey: string,
): CursorPageState {
  const current = getCursorPageState(state, queryKey);
  return current.pageIndex === 0
    ? current
    : { ...current, pageIndex: current.pageIndex - 1 };
}

const EMPTY_SELECTION: ReadonlySet<string> = new Set();

/** Ignore selected IDs from a previous bulk-action/reset context immediately. */
export function getSelectionForResetKey(
  state: ResettableSelection,
  resetKey: number,
): ReadonlySet<string> {
  return state.resetKey === resetKey ? state.selected : EMPTY_SELECTION;
}

export function updateSelectionForResetKey(
  state: ResettableSelection,
  resetKey: number,
  update: (selected: ReadonlySet<string>) => ReadonlySet<string>,
): ResettableSelection {
  return {
    resetKey,
    selected: update(getSelectionForResetKey(state, resetKey)),
  };
}

/** Number of local display pages represented by the currently loaded rows. */
export function getRecordPageCount(recordCount: number, pageSize: number): number {
  if (!Number.isFinite(recordCount) || recordCount <= 0) return 1;
  if (!Number.isFinite(pageSize) || pageSize <= 0) return 1;
  return Math.ceil(recordCount / pageSize);
}

/** Keep a cursor-backed grid's vertical footprint stable while a new search/filter page loads. */
export function getTableLoadingRowCount(input: {
  isLoading: boolean;
  visibleRows: number;
  pageSize: number;
}): number {
  if (!input.isLoading) return 0;
  if (!Number.isFinite(input.pageSize) || input.pageSize <= 0) return 1;
  const stableRows = Number.isFinite(input.visibleRows) && input.visibleRows > 0
    ? Math.floor(input.visibleRows)
    : Math.floor(input.pageSize);
  return Math.min(
    100,
    Math.max(1, stableRows),
  );
}

/** Keep a partial loaded page in place until the following server rows fill it. */
export function getNextTablePageAction({
  page,
  safePage,
  pageCount,
  pageRowsCount,
  pageSize,
  hasMoreRows,
}: NextTablePageInput): NextTablePageAction {
  const isAtLoadedEnd = safePage >= pageCount - 1;
  if (!isAtLoadedEnd) return { page: safePage + 1, loadMore: false };
  if (!hasMoreRows) return { page: safePage, loadMore: false };

  // If filtering leaves this last page short, append results to the same page.
  // Advance first only when the visible page is already full.
  const nextPage = page > safePage
    ? page
    : pageRowsCount === pageSize
      ? safePage + 1
      : safePage;
  return { page: nextPage, loadMore: true };
}
