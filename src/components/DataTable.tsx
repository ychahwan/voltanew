import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/lib/i18n";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getSelectionForResetKey,
  getNextTablePageAction,
  getRecordPageCount,
  getTableLoadingRowCount,
  updateSelectionForResetKey,
  type ResettableSelection,
} from "@/lib/data-table-pagination";
import { normalizeServerSearchTerm } from "@/lib/server-search";

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  /** accessor for sorting + filtering; defaults to row[key] */
  value?: (row: T) => string | number | null | undefined;
  /** render the cell (defaults to the raw value) */
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
  className?: string;
  align?: "left" | "right" | "center";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** enable the global search box */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** initial page size; defaults to 10 — the user can change it per table */
  pageSize?: number;
  /** Optional per-table page-size menu, clamped by maxPageSize. */
  pageSizeChoices?: number[];
  /** Exact server-side total for this query scope, when available. */
  totalRecordCount?: number;
  /** Maximum local page size, useful when rows come from a bounded server page. */
  maxPageSize?: number;
  /** When true, Next fetches another server page after the loaded rows are shown. */
  hasMoreRows?: boolean;
  isLoadingMore?: boolean;
  /** Keep the grid mounted while a query is refreshing its first cursor page. */
  isLoading?: boolean;
  onLoadMore?: (pageSize: number) => void;
  /** Direct cursor navigation for bounded server pages; never accumulates visited rows. */
  cursorNavigation?: {
    pageNumber: number;
    canPrevious: boolean;
    canNext: boolean;
    onPrevious: () => void;
    onNext: () => void;
    onPageSizeChange: (pageSize: number) => void;
  };
  /** per-column select-style filter: (row) => filter key */
  filters?: {
    key: string;
    label: string;
    options: { value: string; label: string }[];
    match: (row: T, value: string) => boolean;
  }[];
  /** Called whenever the active filter selections change (key → value, only set keys). */
  onFilteredChange?: (filterValues: Record<string, string>) => void;
  /** Called whenever the global search text changes ("" when cleared). */
  onSearchChange?: (query: string) => void;
  /** Rows are already searched by the backend; do not filter just the loaded cursor rows again. */
  serverSearch?: boolean;
  /** Select filters are already applied by the backend across the full result set. */
  serverFilters?: boolean;
  /** Sort is applied by the backend across the full result set. */
  serverSort?: boolean;
  onServerSortChange?: (key: string | null, direction: "asc" | "desc") => void;
  /** Minimum character count before reporting a remote search term. Defaults to 2. */
  serverSearchMinLength?: number;
  /**
   * Called with the row keys of the full visible (filtered + sorted) row set
   * across pages. Consumers mirror summary cards / bulk scopes to exactly
   * what the table shows instead of re-implementing filter + search logic.
   */
  onVisibleRowsChange?: (keys: string[]) => void;
  /** Called with only the current page, after sorting and filtering. */
  onPageRowsChange?: (rows: T[]) => void;
  /** Extra toolbar controls (page-level selects, comboboxes…) rendered in the
   *  same row as the search box and the built-in filters. */
  toolbarExtra?: React.ReactNode;
  /** Renders a checkbox column and reports the selected row keys upward. */
  selectable?: boolean;
  /** Selected row keys (only meaningful together with `selectable`). */
  onSelectionChange?: (keys: string[]) => void;
  /** Bump to clear the selection from outside (e.g. after a bulk delete). */
  selectionResetKey?: number;
  emptyState?: React.ReactNode;
  onRowClick?: (row: T) => void;
  renderRowDetails?: (row: T) => React.ReactNode;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const COLUMN_MIN_WIDTH = 56;
const KEYBOARD_RESIZE_STEP = 16;

function rowValue<T>(row: T, key: string): unknown {
  if (row === null || (typeof row !== "object" && typeof row !== "function")) {
    return undefined;
  }
  return Reflect.get(row, key);
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  searchable = true,
  searchPlaceholder = "Search…",
  pageSize = 10,
  pageSizeChoices,
  totalRecordCount,
  maxPageSize = 100,
  hasMoreRows = false,
  isLoadingMore = false,
  isLoading = false,
  onLoadMore,
  cursorNavigation,
  filters = [],
  onFilteredChange,
  onSearchChange,
  serverSearch = false,
  serverFilters = false,
  serverSort = false,
  onServerSortChange,
  serverSearchMinLength = 2,
  onVisibleRowsChange,
  onPageRowsChange,
  toolbarExtra,
  selectable = false,
  onSelectionChange,
  selectionResetKey = 0,
  emptyState,
  onRowClick,
  renderRowDetails,
}: DataTableProps<T>) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const [query, setQuery] = React.useState("");
  const searchHintId = React.useId();
  const showSearchHint = Boolean(
    onSearchChange &&
    query.trim() &&
    !normalizeServerSearchTerm(query, serverSearchMinLength),
  );
  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(0);
  const [pageSizeState, setPageSizeState] = React.useState(pageSize);
  const [filterValues, setFilterValues] = React.useState<
    Record<string, string>
  >({});
  const [selectionState, setSelectionState] =
    React.useState<ResettableSelection>(() => ({
      resetKey: selectionResetKey,
      selected: new Set<string>(),
    }));
  // Column widths set by the user via the header drag handles (px).
  const [colWidths, setColWidths] = React.useState<Record<string, number>>({});
  const setColumnWidth = (key: string, width: number) =>
    setColWidths((prev) => ({
      ...prev,
      [key]: Math.max(COLUMN_MIN_WIDTH, Math.round(width)),
    }));
  const clearColumnWidth = (key: string) =>
    setColWidths((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  const selected = getSelectionForResetKey(selectionState, selectionResetKey);
  const currentPageSize = Math.min(pageSizeState, maxPageSize);
  const pageSizeOptions = React.useMemo(
    () =>
      [
        ...new Set([
          ...(pageSizeChoices ?? PAGE_SIZE_OPTIONS).filter(
            (size) => Number.isSafeInteger(size) && size > 0 && size <= maxPageSize,
          ),
          currentPageSize,
        ]),
      ].sort((left, right) => left - right),
    [currentPageSize, maxPageSize, pageSizeChoices],
  );
  const hasRemoteSearch = onSearchChange !== undefined;

  const filtered = React.useMemo(() => {
    let out = rows;
    // Remote directories must not locally filter a partial server result once
    // a full remote term has been entered. For shorter terms, keep local
    // filtering useful on the currently loaded page instead of making the
    // search box appear inert while asking the user to type more characters.
    const remoteTerm = hasRemoteSearch
      ? normalizeServerSearchTerm(query, serverSearchMinLength)
      : "";
    const q = serverSearch || remoteTerm ? "" : query.trim().toLowerCase();
    if (q) {
      out = out.filter((row) =>
        columns.some((col) => {
          const v = col.value ? col.value(row) : rowValue(row, col.key);
          return String(v ?? "")
            .toLowerCase()
            .includes(q);
        }),
      );
    }
    if (!serverFilters) {
      for (const f of filters) {
        const fv = filterValues[f.key];
        if (fv) out = out.filter((row) => f.match(row, fv));
      }
    }
    return out;
  }, [
    rows,
    columns,
    query,
    filters,
    serverFilters,
    filterValues,
    serverSearch,
    hasRemoteSearch,
    serverSearchMinLength,
  ]);

  const sorted = React.useMemo(() => {
    if (serverSort) return filtered;
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return filtered;
    const get = (row: T) =>
      col.value ? col.value(row) : rowValue(row, col.key);
    const out = [...filtered].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "number" && typeof vb === "number") {
        return va - vb;
      }
      return String(va).localeCompare(String(vb), undefined, { numeric: true });
    });
    return sortDir === "asc" ? out : out.reverse();
  }, [filtered, sortKey, sortDir, columns, serverSort]);

  // Report active filters upward (e.g. so a dialog can mirror "the clients
  // the user filtered to" without re-deriving them).
  React.useEffect(() => {
    onFilteredChange?.(filterValues);
  }, [filterValues, onFilteredChange]);

  // Report the visible (filtered + sorted) row keys across pages so parents
  // can mirror "what the user sees" without duplicating filter/search logic.
  // Fires only when the key sequence actually changes — not on parent
  // re-renders with unstable inline callbacks (ref-based, loop-safe).
  const visibleKeys = React.useMemo(() => sorted.map(rowKey), [sorted, rowKey]);
  const visibleKeysSig = visibleKeys.join("\n");
  const onVisibleRowsRef = React.useRef(onVisibleRowsChange);
  React.useEffect(() => {
    onVisibleRowsRef.current = onVisibleRowsChange;
  });
  React.useEffect(() => {
    onVisibleRowsRef.current?.(visibleKeys);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKeysSig]);

  // Report selection changes upward.
  React.useEffect(() => {
    if (selectable) onSelectionChange?.([...selected]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, selectable]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / currentPageSize));
  const loadedPageCount = getRecordPageCount(rows.length, currentPageSize);
  const hasLocalFiltering =
    query.trim().length > 0 || Object.values(filterValues).some(Boolean);
  const exactRecordCount =
    !hasLocalFiltering &&
    totalRecordCount !== undefined &&
    Number.isSafeInteger(totalRecordCount) &&
    totalRecordCount >= 0
      ? totalRecordCount
      : undefined;
  const reportedPageCount =
    exactRecordCount !== undefined
      ? getRecordPageCount(exactRecordCount, currentPageSize)
      : loadedPageCount;
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(
    safePage * currentPageSize,
    (safePage + 1) * currentPageSize,
  );
  const [stableLoadingLayout, setStableLoadingLayout] = React.useState({
    pageSize: currentPageSize,
    rowCount: currentPageSize,
  });
  if (stableLoadingLayout.pageSize !== currentPageSize) {
    setStableLoadingLayout({
      pageSize: currentPageSize,
      rowCount: currentPageSize,
    });
  } else if (
    !isLoading &&
    pageRows.length > 0 &&
    stableLoadingLayout.rowCount !== pageRows.length
  ) {
    setStableLoadingLayout({
      pageSize: currentPageSize,
      rowCount: pageRows.length,
    });
  }
  const canLoadMore = hasMoreRows && onLoadMore !== undefined;
  const atLoadedEnd = safePage >= pageCount - 1;
  const pageRowsSig = pageRows.map(rowKey).join("\n");
  const onPageRowsRef = React.useRef(onPageRowsChange);
  React.useEffect(() => {
    onPageRowsRef.current = onPageRowsChange;
  });
  React.useEffect(() => {
    onPageRowsRef.current?.(pageRows);
    // Row identity changes need not notify consumers when the page keys are unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageRowsSig]);

  // Selection helpers operate on ALL filtered rows (across pages), so
  // "select all" after a search targets exactly what the user sees filtered.
  const filteredKeys = React.useMemo(
    () => filtered.map(rowKey),
    [filtered, rowKey],
  );
  const allSelected =
    filteredKeys.length > 0 && filteredKeys.every((k) => selected.has(k));
  const someSelected = filteredKeys.some((k) => selected.has(k));

  const toggleAll = () => {
    setSelectionState((prev) =>
      updateSelectionForResetKey(prev, selectionResetKey, (current) => {
        const next = new Set(current);
        if (allSelected) {
          for (const k of filteredKeys) next.delete(k);
        } else {
          for (const k of filteredKeys) next.add(k);
        }
        return next;
      }),
    );
  };

  const toggleOne = (key: string) => {
    setSelectionState((prev) =>
      updateSelectionForResetKey(prev, selectionResetKey, (current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    );
  };

  const toggleSort = (key: string) => {
    let direction: "asc" | "desc";
    if (sortKey === key) {
      direction = sortDir === "asc" ? "desc" : "asc";
      setSortDir(direction);
    } else {
      direction = "asc";
      setSortKey(key);
      setSortDir(direction);
    }
    if (serverSort) onServerSortChange?.(key, direction);
  };

  const selectSort = (key: string | null) => {
    setSortKey(key);
    setSortDir("asc");
    if (serverSort) onServerSortChange?.(key, "asc");
  };

  const span = columns.length + (selectable ? 1 : 0);
  const loadingRowCount = getTableLoadingRowCount({
    isLoading,
    visibleRows: isLoading ? stableLoadingLayout.rowCount : pageRows.length,
    pageSize: currentPageSize,
  });

  return (
    <div className="min-w-0 space-y-3" aria-busy={isLoading}>
      {(searchable || filters.length > 0) && (
        <div className="grid grid-cols-1 gap-2 max-sm:[&>*]:w-full max-sm:[&>*]:min-w-0 sm:flex sm:flex-wrap sm:items-center">
          {searchable && (
            <div className="relative w-full sm:w-56">
              <div className="relative">
                <Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={query}
                  aria-label={searchPlaceholder}
                  aria-describedby={showSearchHint ? searchHintId : undefined}
                  onChange={(e) => {
                    const nextQuery = e.target.value;
                    setQuery(nextQuery);
                    setPage(0);
                    onSearchChange?.(
                      normalizeServerSearchTerm(
                        nextQuery,
                        serverSearchMinLength,
                      ),
                    );
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full ps-8"
                />
              </div>
              {showSearchHint && (
                <p
                  id={searchHintId}
                  className="mt-1 text-xs text-muted-foreground"
                >
                  {t(
                    "Type at least {count} characters to search the full directory.",
                    { count: serverSearchMinLength },
                  )}
                </p>
              )}
            </div>
          )}
          {filters.map((f) => (
            <select
              key={f.key}
              aria-label={f.label}
              value={filterValues[f.key] ?? ""}
              onChange={(e) => {
                setFilterValues((m) => ({ ...m, [f.key]: e.target.value }));
                setPage(0);
              }}
              className="h-9 min-w-0 flex-1 basis-[calc(50%-0.25rem)] rounded-md border border-input bg-background px-3 text-sm shadow-xs sm:flex-none sm:basis-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="">
                {t(f.label)}: {t("all")}
              </option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ))}
          {toolbarExtra}
        </div>
      )}

      {loadingRowCount > 0 && (
        <div
          className="flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t("Loading…")}
        </div>
      )}
      {isMobile ? (
        <div className="min-w-0 space-y-2">
          {(selectable || columns.some((c) => c.sortable !== false)) && (
            <div className="flex items-center justify-between gap-2 px-1">
              {selectable ? (
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Checkbox
                    aria-label={t("Select all rows")}
                    checked={
                      allSelected
                        ? true
                        : someSelected
                          ? "indeterminate"
                          : false
                    }
                    onCheckedChange={toggleAll}
                  />
                  {t("Select all rows")}
                </label>
              ) : (
                <span />
              )}
              <div
                className={cn(
                  "flex items-center gap-1",
                  !selectable && "w-full",
                  selectable && "min-w-0 flex-1 justify-end",
                )}
              >
                <select
                  aria-label={t("Sort by")}
                  value={sortKey ?? ""}
                  onChange={(e) => selectSort(e.target.value || null)}
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  <option value="">{t("Sort by")}</option>
                  {columns
                    .filter(
                      (c) =>
                        c.sortable !== false &&
                        typeof c.header === "string" &&
                        c.header.trim(),
                    )
                    .map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.header}
                      </option>
                    ))}
                </select>
                {sortKey && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-8"
                    aria-label={t(
                      sortDir === "asc" ? "Ascending" : "Descending",
                    )}
                    onClick={() => toggleSort(sortKey!)}
                  >
                    {sortDir === "asc" ? (
                      <ArrowUp className="size-4" />
                    ) : (
                      <ArrowDown className="size-4" />
                    )}
                  </Button>
                )}
              </div>
            </div>
          )}
          {loadingRowCount > 0 ? (
            Array.from({ length: loadingRowCount }, (_, i) => (
              <div
                key={`loading-${i}`}
                aria-hidden="true"
                className="space-y-2 rounded-xl border bg-card p-3"
              >
                <span className="block h-4 w-1/2 animate-pulse rounded bg-muted" />
                <span className="block h-4 w-3/4 animate-pulse rounded bg-muted" />
                <span className="block h-4 w-2/3 animate-pulse rounded bg-muted" />
              </div>
            ))
          ) : pageRows.length === 0 ? (
            <div className="flex h-32 items-center justify-center rounded-xl border bg-card text-center">
              {emptyState ?? (
                <span className="text-sm text-muted-foreground">
                  {t("No results")}
                </span>
              )}
            </div>
          ) : (
            pageRows.map((row) => {
              const key = rowKey(row);
              const details = renderRowDetails?.(row);
              const renderCell = (col: Column<T>) =>
                col.render
                  ? col.render(row)
                  : String(
                      col.value
                        ? (col.value(row) ?? "—")
                        : (rowValue(row, col.key) ?? "—"),
                    );
              const labelled = (col: Column<T>) =>
                typeof col.header === "string" && col.header.trim() !== "";
              const [titleCol, ...restCols] = columns;
              return (
                <div
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    "min-w-0 rounded-xl border bg-card p-3 text-sm",
                    onRowClick && "cursor-pointer active:bg-muted/50",
                    selectable &&
                      selected.has(key) &&
                      "border-primary/50 bg-primary/5",
                  )}
                >
                  <div className="flex items-start gap-3">
                    {selectable && (
                      <Checkbox
                        aria-label={t("Select row")}
                        className="mt-0.5"
                        checked={selected.has(key)}
                        onClick={(e) => e.stopPropagation()}
                        onCheckedChange={() => toggleOne(key)}
                      />
                    )}
                    {titleCol && (
                      <div className="min-w-0 flex-1 break-words font-medium">
                        {renderCell(titleCol)}
                      </div>
                    )}
                  </div>
                  <dl className="mt-2 space-y-1.5">
                    {restCols.map((col) =>
                      labelled(col) ? (
                        <div
                          key={col.key}
                          className="flex min-w-0 items-start justify-between gap-3"
                        >
                          <dt className="shrink-0 text-muted-foreground">
                            {col.header}
                          </dt>
                          <dd className="min-w-0 break-words text-end tabular-nums">
                            {renderCell(col)}
                          </dd>
                        </div>
                      ) : (
                        <div
                          key={col.key}
                          className="flex min-w-0 justify-end pt-1"
                        >
                          {renderCell(col)}
                        </div>
                      ),
                    )}
                  </dl>
                  {details && (
                    <div className="-mx-3 -mb-3 mt-3 overflow-hidden rounded-b-xl bg-muted/30">
                      {details}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <Table
            className="tabular-nums"
            containerClassName="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                {selectable && (
                  <TableHead className="w-10 text-center">
                    <Checkbox
                      aria-label={t("Select all rows")}
                      checked={
                        allSelected
                          ? true
                          : someSelected
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={toggleAll}
                    />
                  </TableHead>
                )}
                {columns.map((col) => {
                  const active = sortKey === col.key;
                  const sortable = col.sortable !== false;
                  const Icon = active
                    ? sortDir === "asc"
                      ? ArrowUp
                      : ArrowDown
                    : ArrowUpDown;
                  return (
                    <TableHead
                      key={col.key}
                      scope="col"
                      aria-sort={
                        sortable && active
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : undefined
                      }
                      className={cn(
                        "relative h-10 px-3",
                        col.align === "right" && "text-end",
                        col.align === "center" && "text-center",
                        col.className,
                      )}
                      style={
                        colWidths[col.key] !== undefined
                          ? { width: colWidths[col.key] }
                          : undefined
                      }
                    >
                      {!sortable ? (
                        col.header
                      ) : (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={cn(
                            "inline-flex min-h-8 items-center gap-1.5 rounded-sm font-medium transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
                            active && "text-primary",
                            col.align === "right" && "flex-row-reverse",
                          )}
                        >
                          {col.header}
                          <Icon
                            aria-hidden="true"
                            className={cn(
                              "size-3.5 shrink-0",
                              !active && "text-muted-foreground",
                            )}
                          />
                        </button>
                      )}
                      <span
                        role="separator"
                        aria-orientation="vertical"
                        aria-label={t("Resize column: {column}", {
                          column: col.key,
                        })}
                        title={t("Drag to resize · double-click to reset")}
                        tabIndex={0}
                        className="absolute inset-y-1 end-0 z-10 w-1.5 cursor-col-resize touch-none rounded-full hover:bg-ring/60 focus-visible:bg-ring/60 focus-visible:outline-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const th = e.currentTarget.parentElement;
                          if (!th) return;
                          const startX = e.clientX;
                          const startWidth = th.getBoundingClientRect().width;
                          const isRtl =
                            getComputedStyle(th).direction === "rtl" ? -1 : 1;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          const onMove = (ev: PointerEvent) => {
                            const delta = (ev.clientX - startX) * isRtl;
                            setColumnWidth(col.key, startWidth + delta);
                          };
                          const onUp = () => {
                            window.removeEventListener("pointermove", onMove);
                            window.removeEventListener("pointerup", onUp);
                            window.removeEventListener("pointercancel", onUp);
                          };
                          window.addEventListener("pointermove", onMove);
                          window.addEventListener("pointerup", onUp);
                          window.addEventListener("pointercancel", onUp);
                        }}
                        onDoubleClick={() => clearColumnWidth(col.key)}
                        onKeyDown={(e) => {
                          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight")
                            return;
                          e.preventDefault();
                          const th = e.currentTarget.parentElement;
                          if (!th) return;
                          const isRtl =
                            getComputedStyle(th).direction === "rtl" ? -1 : 1;
                          const delta =
                            (e.key === "ArrowRight"
                              ? KEYBOARD_RESIZE_STEP
                              : -KEYBOARD_RESIZE_STEP) * isRtl;
                          const currentWidth =
                            colWidths[col.key] ??
                            th.getBoundingClientRect().width;
                          setColumnWidth(col.key, currentWidth + delta);
                        }}
                      />
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingRowCount > 0 ? (
                <>
                  {Array.from({ length: loadingRowCount }, (_, rowIndex) => (
                    <TableRow key={`loading-${rowIndex}`} aria-hidden="true">
                      {selectable && (
                        <TableCell className="text-center">
                          <span className="mx-auto block size-4 animate-pulse rounded-sm bg-muted" />
                        </TableCell>
                      )}
                      {columns.map((column) => (
                        <TableCell
                          key={column.key}
                          className={cn("px-3", column.className)}
                        >
                          <span className="block h-4 w-3/4 animate-pulse rounded bg-muted" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </>
              ) : pageRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={span} className="h-32 text-center">
                    {emptyState ?? (
                      <span className="text-sm text-muted-foreground">
                        {t("No results")}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                pageRows.map((row) => {
                  const key = rowKey(row);
                  const details = renderRowDetails?.(row);
                  return (
                    <React.Fragment key={key}>
                      <TableRow
                        onClick={onRowClick ? () => onRowClick(row) : undefined}
                        className={cn(onRowClick && "cursor-pointer")}
                      >
                        {selectable && (
                          <TableCell className="text-center">
                            <Checkbox
                              aria-label={t("Select row")}
                              checked={selected.has(key)}
                              onClick={(e) => e.stopPropagation()}
                              onCheckedChange={() => toggleOne(key)}
                            />
                          </TableCell>
                        )}
                        {columns.map((col) => (
                          <TableCell
                            key={col.key}
                            className={cn(
                              "px-3",
                              col.align === "right" && "text-end",
                              col.align === "center" && "text-center",
                              col.className,
                            )}
                            style={
                              colWidths[col.key] !== undefined
                                ? { width: colWidths[col.key] }
                                : undefined
                            }
                          >
                            {col.render
                              ? col.render(row)
                              : String(
                                  col.value
                                    ? (col.value(row) ?? "—")
                                    : (rowValue(row, col.key) ?? "—"),
                                )}
                          </TableCell>
                        ))}
                      </TableRow>
                      {details && (
                        <TableRow className="bg-muted/30 hover:bg-muted/30">
                          <TableCell
                            colSpan={span}
                            className="whitespace-normal p-0"
                          >
                            {details}
                          </TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {cursorNavigation && exactRecordCount === undefined
              ? t("Page {page} · {count} records on this page", {
                  page: cursorNavigation.pageNumber,
                  count: sorted.length,
                })
              : exactRecordCount !== undefined
                ? t("Total {count} records · {pages} pages", {
                    count: exactRecordCount,
                    pages: reportedPageCount,
                  })
                : canLoadMore
                  ? t("Loaded {count} records · at least {pages} pages", {
                      count: rows.length,
                      pages: loadedPageCount,
                    })
                  : t("Total {count} records · {pages} pages", {
                      count: rows.length,
                      pages: loadedPageCount,
                    })}
            {cursorNavigation && exactRecordCount !== undefined
              ? ` · ${t("page")} ${cursorNavigation.pageNumber} / ${reportedPageCount}`
              : !cursorNavigation &&
                sorted.length > 0 &&
                ` · ${t("page")} ${safePage + 1} / ${reportedPageCount}`}
          </span>
          {sorted.length !== rows.length && (
            <span>
              {t("Showing {count} matching loaded records", {
                count: sorted.length,
              })}
            </span>
          )}
          {selectable && selected.size > 0 && (
            <span className="font-medium text-foreground">
              {selected.size} {t("selected")}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            {t("Rows per page")}
            <select
              aria-label={t("Rows per page")}
              value={currentPageSize}
              onChange={(e) => {
                const nextPageSize = Math.min(
                  Number(e.target.value),
                  maxPageSize,
                );
                setPageSizeState(nextPageSize);
                setPage(0);
                cursorNavigation?.onPageSizeChange(nextPageSize);
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {pageSizeOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={
              cursorNavigation
                ? !cursorNavigation.canPrevious || isLoading
                : safePage === 0
            }
            onClick={() =>
              cursorNavigation
                ? cursorNavigation.onPrevious()
                : setPage((p) => Math.max(0, p - 1))
            }
          >
            <ChevronLeft className="size-4 rtl:rotate-180" /> {t("Prev")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={
              cursorNavigation
                ? !cursorNavigation.canNext || isLoading
                : atLoadedEnd && (!canLoadMore || isLoadingMore)
            }
            onClick={() => {
              if (cursorNavigation) {
                cursorNavigation.onNext();
                return;
              }
              const action = getNextTablePageAction({
                page,
                safePage,
                pageCount,
                pageRowsCount: pageRows.length,
                pageSize: currentPageSize,
                hasMoreRows: canLoadMore,
              });
              if (atLoadedEnd && (!canLoadMore || isLoadingMore)) return;
              if (action.page !== page) setPage(action.page);
              if (action.loadMore) onLoadMore?.(currentPageSize);
            }}
          >
            {isLoadingMore && atLoadedEnd ? t("Loading…") : t("Next")}
            <ChevronRight className="size-4 rtl:rotate-180" />
          </Button>
        </div>
      </div>
    </div>
  );
}
