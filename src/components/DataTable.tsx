import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/lib/i18n";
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
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";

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
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  searchable = true,
  searchPlaceholder = "Search…",
  pageSize = 10,
  filters = [],
  onFilteredChange,
  onSearchChange,
  onVisibleRowsChange,
  onPageRowsChange,
  toolbarExtra,
  selectable = false,
  onSelectionChange,
  selectionResetKey = 0,
  emptyState,
  onRowClick,
}: DataTableProps<T>) {
  const { t } = useLanguage();
  const [query, setQuery] = React.useState("");
  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc");
  const [page, setPage] = React.useState(0);
  const [pageSizeState, setPageSizeState] = React.useState(pageSize);
  const [filterValues, setFilterValues] = React.useState<Record<string, string>>({});
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  const filtered = React.useMemo(() => {
    let out = rows;
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter((row) =>
        columns.some((col) => {
          const v = col.value ? col.value(row) : (row as any)[col.key];
          return String(v ?? "").toLowerCase().includes(q);
        }),
      );
    }
    for (const f of filters) {
      const fv = filterValues[f.key];
      if (fv) out = out.filter((row) => f.match(row, fv));
    }
    return out;
  }, [rows, columns, query, filters, filterValues]);

  const sorted = React.useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return filtered;
    const get = (row: T) =>
      col.value ? col.value(row) : (row as any)[col.key];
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
  }, [filtered, sortKey, sortDir, columns]);

  // Report active filters upward (e.g. so a dialog can mirror "the clients
  // the user filtered to" without re-deriving them).
  React.useEffect(() => {
    onFilteredChange?.(filterValues);
  }, [filterValues, onFilteredChange]);

  // Report search text upward (e.g. so summary cards mirror the same visible
  // row set as the table).
  React.useEffect(() => {
    onSearchChange?.(query);
  }, [query, onSearchChange]);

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

  // Clear the selection when the parent asks (e.g. after a bulk delete).
  React.useEffect(() => {
    setSelected(new Set());
  }, [selectionResetKey]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSizeState));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = sorted.slice(safePage * pageSizeState, (safePage + 1) * pageSizeState);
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
  const allSelected = filteredKeys.length > 0 && filteredKeys.every((k) => selected.has(k));
  const someSelected = filteredKeys.some((k) => selected.has(k));

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const k of filteredKeys) next.delete(k);
      } else {
        for (const k of filteredKeys) next.add(k);
      }
      return next;
    });
  };

  const toggleOne = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const span = columns.length + (selectable ? 1 : 0);

  return (
    <div className="space-y-3">
      {(searchable || filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {searchable && (
            <div className="relative">
              <Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder={searchPlaceholder}
                className="w-56 ps-8"
              />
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
              className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="">{t(f.label)}: {t("all")}</option>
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

      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              {selectable && (
                <TableHead className="w-10 text-center">
                  <Checkbox
                    aria-label={t("Select all rows")}
                    checked={allSelected ? true : someSelected ? "indeterminate" : false}
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
              )}
              {columns.map((col) => {
                const active = sortKey === col.key;
                const Icon = !col.sortable
                  ? null
                  : active
                    ? sortDir === "asc"
                      ? ArrowUp
                      : ArrowDown
                    : ArrowUpDown;
                return (
                  <TableHead
                    key={col.key}
                    className={cn(
                      col.align === "right" && "text-end",
                      col.align === "center" && "text-center",
                      col.className,
                    )}
                  >
                    {col.sortable === false ? (
                      col.header
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          "inline-flex items-center gap-1 font-medium transition-colors hover:text-foreground",
                          active && "text-foreground",
                        )}
                      >
                        {col.header}
                        {Icon && <Icon className="size-3.5 text-muted-foreground" />}
                      </button>
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={span} className="h-32 text-center">
                  {emptyState ?? (
                    <span className="text-sm text-muted-foreground">{t("No results")}</span>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              pageRows.map((row) => {
                const key = rowKey(row);
                return (
                  <TableRow
                    key={key}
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
                          col.align === "right" && "text-end",
                          col.align === "center" && "text-center",
                          col.className,
                        )}
                      >
                        {col.render
                          ? col.render(row)
                          : String(
                              col.value
                                ? col.value(row) ?? "—"
                                : (row as any)[col.key] ?? "—",
                            )}
                      </TableCell>
                    ))}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {sorted.length} {t("records")}
            {sorted.length > 0 && ` · ${t("page")} ${safePage + 1} / ${pageCount}`}
          </span>
          {selectable && selected.size > 0 && (
            <span className="font-medium text-foreground">
              {selected.size} {t("selected")}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            {t("Rows per page")}
            <select
              aria-label={t("Rows per page")}
              value={pageSizeState}
              onChange={(e) => {
                setPageSizeState(Number(e.target.value));
                setPage(0);
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {PAGE_SIZE_OPTIONS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </span>
        </div>
        <div className="flex gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            <ChevronLeft className="size-4 rtl:rotate-180" /> {t("Prev")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={safePage >= pageCount - 1}
            onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
          >
            {t("Next")} <ChevronRight className="size-4 rtl:rotate-180" />
          </Button>
        </div>
      </div>
    </div>
  );
}
