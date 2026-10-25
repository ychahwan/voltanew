import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  parseMeterValue,
  validateCell,
  kwhFor,
  worksheetProgress,
  isRowEnterable,
  buildWorksheetAoa,
  parseWorksheetAoa,
  worksheetSheetName,
  worksheetFileName,
  worksheetPrintHtml,
  type WorksheetRow,
} from "@/lib/readings-worksheet";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { printReceiptsHtml } from "@/lib/receipt";
import { cn } from "@/lib/utils";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  FileSpreadsheet,
  Gauge,
  Printer,
  Save,
  Upload,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import { Link } from "react-router";
import { LIMITS } from "@/lib/limits";
import { useLanguage } from "@/lib/i18n";

type WRow = FunctionReturnType<typeof api.readings.worksheet>["page"][number];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export default function ReadingsWorksheet() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const canEnter =
    user?.role === ROLES.FIELD_OPERATOR ||
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN;

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const worksheetPages = usePaginatedQuery(
    api.readings.worksheet,
    canEnter ? { year, month } : "skip",
    { initialNumItems: 25 },
  );
  const raw = worksheetPages.results;
  const setReading = useMutation(api.readings.setReading);
  const importReadings = useMutation(api.readings.importReadings);
  const settings = useQuery(api.settings.get, {}) as
    | { name?: string; zones?: string[] }
    | undefined;

  // Local edits mirror: switchId -> typed string (empty = cleared input).
  const [edits, setEdits] = useState<Map<string, string>>(new Map());
  const [savingCell, setSavingCell] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [zoneFilter, setZoneFilter] = useState("all");
  const [collectorFilter, setCollectorFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cellRefs = useRef<Map<number, HTMLInputElement>>(new Map());

  const rows: WorksheetRow<Id<"switches">>[] = useMemo(
    () =>
      raw.map((r: WRow) => ({
        switchId: r.switchId,
        switchCode: r.switchCode,
        switchType: r.switchType,
        status: r.status,
        clientId: r.clientId,
        clientName: r.clientName,
        clientCode: r.clientCode,
        zone: r.zone ?? "",
        collectors: r.collectors ?? [],
        cabinetId: r.cabinetId,
        prevValue: r.prevValue ?? 0,
        hasPrior: !!r.hasPrior,
        currValue: r.currValue ?? null,
        kwh: r.kwh ?? null,
        via: r.via ?? null,
      })),
    [raw],
  );

  const zones = useMemo(
    () => [...new Set(rows.map((r) => r.zone).filter(Boolean))].sort(),
    [rows],
  );
  const collectors = useMemo(
    () =>
      [...new Set(rows.flatMap((r) => r.collectors).filter(Boolean))].sort(),
    [rows],
  );

  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (zoneFilter !== "all" && r.zone !== zoneFilter) return false;
        if (
          collectorFilter !== "all" &&
          !r.collectors.includes(collectorFilter)
        )
          return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            r.switchCode.toLowerCase().includes(q) ||
            r.clientName.toLowerCase().includes(q) ||
            r.clientCode.toLowerCase().includes(q)
          );
        }
        return true;
      }),
    [rows, zoneFilter, collectorFilter, search],
  );

  const progress = worksheetProgress(visible);

  /** The value shown in a cell: local edit wins over server state. */
  const cellValue = (r: WorksheetRow): string => {
    const edit = edits.get(r.switchId);
    if (edit !== undefined) return edit;
    return r.currValue === null ? "" : String(r.currValue);
  };

  const cellState = (r: WorksheetRow) => {
    const rawStr = edits.get(r.switchId);
    if (rawStr === undefined) {
      return {
        parsed: r.currValue,
        issue: null as ReturnType<typeof validateCell>,
      };
    }
    if (rawStr === "") return { parsed: null, issue: null };
    const parsed = parseMeterValue(rawStr);
    return {
      parsed,
      issue:
        parsed === null
          ? { level: "error" as const, message: t("Not a whole number") }
          : validateCell(r, parsed),
    };
  };

  const saveCell = useCallback(
    async (r: WorksheetRow<Id<"switches">>, rawStr: string) => {
      const parsed = parseMeterValue(rawStr);
      if (rawStr === "") {
        // Cleared the cell: forget the local edit (nothing to save).
        setEdits((prev) => {
          const next = new Map(prev);
          next.delete(r.switchId);
          return next;
        });
        return;
      }
      if (parsed === null) return; // invalid; keep the error visible
      const issue = validateCell(r, parsed);
      if (issue?.level === "error") return;
      setSavingCell(r.switchId);
      try {
        await setReading({
          switchId: r.switchId,
          year,
          month,
          currValue: parsed,
        });
        setEdits((prev) => {
          const next = new Map(prev);
          next.delete(r.switchId);
          return next;
        });
      } catch (e) {
        toast.error(
          friendlyError(e, t("Failed to save {code}", { code: r.switchCode })),
        );
      } finally {
        setSavingCell(null);
      }
    },
    [setReading, t, year, month],
  );

  /** Excel-style keyboard navigation from the active cell. */
  const move = useCallback(
    (delta: number) => {
      setActiveIdx((i) => {
        const next = Math.min(
          Math.max(0, i + delta),
          Math.max(0, visible.length - 1),
        );
        cellRefs.current.get(next)?.focus();
        cellRefs.current.get(next)?.select();
        return next;
      });
    },
    [visible.length],
  );

  const onCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
    r: WorksheetRow<Id<"switches">>,
  ) => {
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      void saveCell(r, (e.target as HTMLInputElement).value);
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      void saveCell(r, (e.target as HTMLInputElement).value);
      move(-1);
    } else if (e.key === "Tab") {
      // Default tab order already walks cells; save on leave.
      void saveCell(r, (e.target as HTMLInputElement).value);
    }
  };

  /** Save every pending edit (button + Ctrl+S). */
  const saveAll = useCallback(async () => {
    const pending = [...edits.entries()].filter(([, value]) => value !== "");
    if (pending.length === 0) {
      toast.info(t("No pending edits"));
      return;
    }
    let ok = 0;
    for (const [id, v] of pending) {
      const r = rows.find((x) => x.switchId === id);
      if (!r) continue;
      const parsed = parseMeterValue(v);
      if (parsed === null || validateCell(r, parsed)?.level === "error")
        continue;
      try {
        await setReading({
          switchId: r.switchId,
          year,
          month,
          currValue: parsed,
        });
        ok++;
      } catch (e) {
        toast.error(
          friendlyError(e, t("Failed to save {code}", { code: r.switchCode })),
        );
      }
    }
    setEdits(new Map());
    toast.success(t("Saved {count} reading(s)", { count: ok }));
  }, [edits, rows, setReading, t, year, month]);

  // Ctrl+S saves all pending edits.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveAll();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saveAll]);

  // ── XLSX export / import / print ──────────────────────────────────────────
  const exportXlsx = () => {
    const aoa = buildWorksheetAoa(visible);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = [
      { wch: 12 },
      { wch: 24 },
      { wch: 10 },
      { wch: 16 },
      { wch: 18 },
      { wch: 9 },
      { wch: 12 },
      { wch: 12 },
      { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, worksheetSheetName(year, month));
    XLSX.writeFile(wb, worksheetFileName(year, month));
  };

  const importXlsx = async (file: File) => {
    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
        header: 1,
        defval: "",
      });
      const { rows: importRows, skipped } = parseWorksheetAoa(aoa);
      if (importRows.length === 0) {
        toast.error(
          t("No usable rows found — expected columns Switch + Current"),
        );
        return;
      }
      const results: { switchCode: string; ok: boolean; error?: string }[] =
        await importReadings({ year, month, rows: importRows });
      const okCount = results.filter((r) => r.ok).length;
      const failed = results.filter((r) => !r.ok);
      if (okCount)
        toast.success(t("Imported {count} reading(s)", { count: okCount }));
      if (failed.length) {
        toast.error(
          t("{count} row(s) rejected: {details}", {
            count: failed.length,
            details:
              failed
                .slice(0, 5)
                .map((f) => `${f.switchCode} (${f.error})`)
                .join(", ") + (failed.length > 5 ? "…" : ""),
          }),
        );
      }
      if (skipped) {
        toast.info(
          t("{count} skipped row(s) (empty or unparseable)", {
            count: skipped,
          }),
        );
      }
    } catch (e) {
      toast.error(friendlyError(e, t("Import failed")));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const printSheet = (blank: boolean) => {
    const html = worksheetPrintHtml(visible, {
      year,
      month,
      tenantName: settings?.name ?? "Utility",
      blank,
    });
    printReceiptsHtml(html, t("Route sheet {month}/{year}", { month, year }));
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Gauge className="size-6 text-primary" />{" "}
            {t("Meter reading worksheet")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Consumption switches only · type a value and press")}{" "}
            <kbd className="rounded border bg-muted px-1 text-[10px]">
              {t("Enter")}
            </kbd>{" "}
            / <kbd className="rounded border bg-muted px-1 text-[10px]">↑↓</kbd>{" "}
            {t("to move ·")}{" "}
            <kbd className="rounded border bg-muted px-1 text-[10px]">
              Ctrl+S
            </kbd>{" "}
            {t("saves all")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/app/readings">
              <X className="size-4" /> {t("Exit Excel mode")}
            </Link>
          </Button>
          <Select
            value={String(month)}
            onValueChange={(v) => {
              setEdits(new Map());
              setActiveIdx(0);
              setMonth(Number(v));
            }}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((m, i) => (
                <SelectItem key={m} value={String(i + 1)}>
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="number"
            className="w-24"
            maxLength={4}
            value={year}
            onChange={(e) => {
              setEdits(new Map());
              setActiveIdx(0);
              setYear(Number(e.target.value));
            }}
          />
        </div>
      </div>

      {/* Toolbar: filters + actions */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <div className="flex flex-col gap-0.5">
          <Select value={zoneFilter} onValueChange={setZoneFilter}>
            <SelectTrigger className="h-9 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All zones")}</SelectItem>
              {zones.map((z) => (
                <SelectItem key={z} value={z}>
                  {z}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[10px] leading-none text-muted-foreground">
            {t("Zone filter")}
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <Select value={collectorFilter} onValueChange={setCollectorFilter}>
            <SelectTrigger className="h-9 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("All collectors")}</SelectItem>
              {collectors.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-[10px] leading-none text-muted-foreground">
            {t("Collector filter")}
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <Input
            maxLength={LIMITS.shortText}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Switch or client…")}
            className="h-9 w-48"
          />
          <span className="text-[10px] leading-none text-muted-foreground">
            {t("Search")}
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="mr-1 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{
                  width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                }}
              />
            </div>
            <span className="text-xs font-medium">
              {progress.done}/{progress.total} {t("done")}
            </span>
          </div>
          <ToolBtn label={t("Export loaded rows to Excel")}>
            <Button variant="outline" size="sm" onClick={exportXlsx}>
              <Download className="size-4" /> Excel
            </Button>
          </ToolBtn>
          <ToolBtn label={t("Import edits from Excel")}>
            <Button
              variant="outline"
              size="sm"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="size-4" />{" "}
              {importing ? t("Importing…") : t("Import")}
            </Button>
          </ToolBtn>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importXlsx(f);
            }}
          />
          <ToolBtn label={t("Print blank sheet for loaded switches")}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => printSheet(true)}
            >
              <Printer className="size-4" /> {t("Print blank")}
            </Button>
          </ToolBtn>
          <ToolBtn label={t("Print loaded rows with kWh")}>
            <Button
              variant="outline"
              size="sm"
              onClick={() => printSheet(false)}
            >
              <Printer className="size-4" /> {t("Print filled")}
            </Button>
          </ToolBtn>
          <ToolBtn label={t("Save every pending cell (Ctrl+S)")}>
            <Button
              size="sm"
              onClick={() => void saveAll()}
              disabled={edits.size === 0}
            >
              <Save className="size-4" /> {t("Save all")} ({edits.size})
            </Button>
          </ToolBtn>
        </div>
      </div>

      {/* Excel-like grid */}
      <div className="overflow-auto rounded-xl border bg-card">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-muted/70 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="w-10 border-b px-2 py-2 text-center">#</th>
              {[
                t("Switch"),
                t("Client"),
                t("Zone"),
                t("Collector"),
                t("Type"),
                t("Prev"),
                t("Current"),
                "kWh",
                "",
              ].map((h) => (
                <th key={h} className="border-b px-2 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {worksheetPages.status === "LoadingFirstPage" ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-3 py-10 text-center text-muted-foreground"
                >
                  {t("Loading worksheet…")}
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-3 py-10 text-center text-muted-foreground"
                >
                  {t("No switches match the current filters.")}
                </td>
              </tr>
            ) : (
              visible.map((r, idx) => {
                const { parsed, issue } = cellState(r);
                const enterable = isRowEnterable(r);
                const filled = r.currValue !== null && !edits.has(r.switchId);
                return (
                  <tr
                    key={r.switchId}
                    className={cn(
                      "border-b last:border-0",
                      idx === activeIdx && "bg-primary/5",
                      !enterable && "opacity-50",
                    )}
                  >
                    <td className="px-2 py-1 text-center text-[11px] text-muted-foreground">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-1">
                      <Link
                        to={`/app/clients/${r.clientId}`}
                        className="font-mono text-xs font-semibold text-primary hover:underline"
                      >
                        {r.switchCode}
                      </Link>
                      {!enterable && (
                        <Badge
                          variant="secondary"
                          className="ml-1 border-0 text-[9px]"
                        >
                          {t(r.status)}
                        </Badge>
                      )}
                    </td>
                    <td className="max-w-44 truncate px-2 py-1">
                      {r.clientName}
                    </td>
                    <td className="px-2 py-1 text-xs text-muted-foreground">
                      {r.zone || "—"}
                    </td>
                    <td className="max-w-32 truncate px-2 py-1 text-xs text-muted-foreground">
                      {r.collectors.join(", ") || "—"}
                    </td>
                    <td className="px-2 py-1 text-xs">{r.switchType}</td>
                    <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">
                      {r.hasPrior ? r.prevValue.toLocaleString() : "—"}
                    </td>
                    <td className="w-32 px-1 py-1">
                      {canEnter && enterable ? (
                        <div className="relative">
                          <Input
                            ref={(el) => {
                              if (el) cellRefs.current.set(idx, el);
                              else cellRefs.current.delete(idx);
                            }}
                            value={cellValue(r)}
                            maxLength={LIMITS.numeric}
                            onChange={(e) =>
                              setEdits((prev) => {
                                const next = new Map(prev);
                                next.set(r.switchId, e.target.value);
                                return next;
                              })
                            }
                            onKeyDown={(e) => onCellKeyDown(e, idx, r)}
                            onBlur={() => {
                              const v = edits.get(r.switchId);
                              if (v !== undefined) void saveCell(r, v);
                            }}
                            inputMode="numeric"
                            placeholder="—"
                            disabled={savingCell === r.switchId}
                            className={cn(
                              "h-8 tabular-nums",
                              issue?.level === "error" &&
                                "border-rose-400 focus-visible:ring-rose-300",
                              issue?.level === "warn" &&
                                "border-amber-400 focus-visible:ring-amber-300",
                              parsed !== null &&
                                issue === null &&
                                edits.has(r.switchId) &&
                                "border-emerald-400",
                            )}
                          />
                          {savingCell === r.switchId && (
                            <span className="absolute right-2 top-2 size-3 animate-spin rounded-full border border-primary border-t-transparent" />
                          )}
                        </div>
                      ) : (
                        <span className="block px-2 py-1.5 tabular-nums">
                          {r.currValue === null
                            ? "—"
                            : r.currValue.toLocaleString()}
                        </span>
                      )}
                      {issue && (
                        <p
                          className={cn(
                            "mt-0.5 text-[10px]",
                            issue.level === "error"
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-amber-600 dark:text-amber-400",
                          )}
                        >
                          {issue.message}
                        </p>
                      )}
                    </td>
                    <td className="px-2 py-1 text-right font-semibold tabular-nums">
                      {parsed !== null
                        ? kwhFor(r, parsed).toLocaleString()
                        : filled && r.kwh !== null
                          ? r.kwh.toLocaleString()
                          : "—"}
                    </td>
                    <td className="w-6 px-1">
                      {parsed !== null &&
                      issue === null &&
                      edits.has(r.switchId) ? (
                        <Check className="size-3.5 text-emerald-500" />
                      ) : filled ? (
                        <Check className="size-3.5 text-emerald-500/60" />
                      ) : null}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {(worksheetPages.status === "CanLoadMore" ||
        worksheetPages.status === "LoadingMore") && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <CursorPaginationSummary
            recordCount={raw.length}
            pageSize={25}
            hasMore
            label={t("Switches")}
          />
          <CursorNextButton
            onClick={() => worksheetPages.loadMore(25)}
            loading={worksheetPages.status === "LoadingMore"}
          />
        </div>
      )}
      {worksheetPages.status === "Exhausted" && raw.length > 0 && (
        <div className="flex justify-center text-sm text-muted-foreground">
          <CursorPaginationSummary
            recordCount={raw.length}
            pageSize={25}
            hasMore={false}
            label={t("Switches")}
          />
        </div>
      )}

      <p className="flex items-center gap-3 text-xs text-muted-foreground">
        <FileSpreadsheet className="size-3.5" />
        Excel tip: export, fill the <b>{t("Current")}</b> column in Excel, then
        import the same file — {t("values are matched by switch code")}.{" "}
        {t("The kWh column is recalculated automatically.")}
        <span className="ml-auto flex items-center gap-1">
          Jump with <ArrowUp className="size-3" />{" "}
          <ArrowDown className="size-3" />
        </span>
      </p>
    </div>
  );
}

function ToolBtn({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      {children}
      <span className="max-w-24 truncate text-center text-[9px] leading-none text-muted-foreground">
        {label}
      </span>
    </div>
  );
}
