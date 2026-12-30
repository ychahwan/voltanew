import { useQuery, useMutation } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { friendlyError } from "@/lib/auth-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable, type Column } from "@/components/DataTable";
import { useAuth } from "@/hooks/use-auth";
import { ROLES } from "@/convex/schema";
import { usePeriod } from "@/hooks/use-period";
import { MONTH_NAMES } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import {
  getCursorPageState,
  getNextCursorPageState,
  getPreviousCursorPageState,
  type CursorPageState,
} from "@/lib/data-table-pagination";
import { useLanguage } from "@/lib/i18n";
import { FileSpreadsheet, Gauge, Pencil, Plus, Sparkles, Trash2, Zap } from "lucide-react";

import {
  type Reading,
  type SwitchOption,
} from "./readings/types";

export default function Readings() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const canEnter = user?.role === ROLES.FIELD_OPERATOR ||
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const canOpenClient = user?.role === ROLES.OFFICE_OPERATOR ||
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const period = usePeriod();
  const year = period.year;
  const month = period.month;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<{
    key: "switch" | "client" | "prev" | "curr" | "kwh" | "via";
    direction: "asc" | "desc";
  } | null>(null);
  const [cursorState, setCursorState] = useState<CursorPageState>({
    queryKey: "",
    cursors: [null],
    pageIndex: 0,
  });
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const queryKey = JSON.stringify([year, month, debouncedSearch, sort, pageSize]);
  const activeCursor = getCursorPageState(cursorState, queryKey);
  const readingPage = useQuery(api.readings.listByPeriodPage, {
    year,
    month,
    paginationOpts: {
      cursor: activeCursor.cursors[activeCursor.pageIndex] ?? null,
      numItems: pageSize,
    },
    ...(debouncedSearch.length >= 2 ? { search: debouncedSearch } : {}),
    ...(sort ? { sortBy: sort.key, sortDirection: sort.direction } : {}),
  });
  const readingCount = useQuery(api.readings.directoryCountByPeriod, { year, month });
  const readings = readingPage?.page ?? [];
  const recordReading = useMutation(api.readings.record);
  const updateReading = useMutation(api.readings.update);
  const removeReading = useMutation(api.readings.remove);

  const [open, setOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Reading | null>(null);
  const [editValue, setEditValue] = useState("");
  const [selYear, setSelYear] = useState(year);
  const [selMonth, setSelMonth] = useState(month);
  const [form, setForm] = useState<{ switchId: Id<"switches"> | ""; currValue: string }>({ switchId: "", currValue: "" });
  const [switchSearch, setSwitchSearch] = useState("");
  const [selectedSwitchOption, setSelectedSwitchOption] = useState<SwitchOption | null>(null);
  const switchOptions = useQuery(
    api.readings.searchActiveConsumptionSwitches,
    open && switchSearch.trim().length >= 2 ? { q: switchSearch } : "skip",
  );

  const columns: Column<Reading>[] = [
    {
      key: "switch",
      header: t("Switch"),
      value: (r) => r.switchCode,
      render: (r) => (
        <Link
          to={`/app/network/switches/${r.switchId}`}
          className="inline-flex items-center gap-1.5 font-mono text-xs text-primary hover:underline"
          title={t("View switch details")}
          aria-label={t("View switch {code} details", { code: r.switchCode })}
        >
          <Zap className="size-3.5" /> {r.switchCode}
        </Link>
      ),
    },
    {
      key: "client",
      header: t("Client"),
      value: (r) => r.clientName,
      render: (r) => canOpenClient ? (
        <Link to={`/app/clients/${r.clientId}`} className="text-primary hover:underline">
          {r.clientName}
        </Link>
      ) : <span>{r.clientName}</span>,
    },
    {
      key: "prev",
      header: t("Prev"),
      value: (r) => r.prevValue,
      render: (r) => (
        <span className="text-muted-foreground">{r.prevValue.toLocaleString()}</span>
      ),
    },
    {
      key: "curr",
      header: t("Current"),
      value: (r) => r.currValue,
      render: (r) => r.currValue.toLocaleString(),
    },
    {
      key: "kwh",
      header: t("kWh"),
      value: (r) => r.kwh,
      render: (r) => <span className="font-semibold">{r.kwh}</span>,
    },
    {
      key: "via",
      header: t("Source"),
      value: (r) => r.via ?? "manual",
      render: (r) =>
        r.via === "ai" ? (
          <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300">
            <Sparkles className="size-3.5" /> AI
          </span>
        ) : (
          <span className="text-muted-foreground">{t("Manual")}</span>
        ),
    },
    {
      key: "actions",
      header: t("Actions"),
      sortable: false,
      render: (r) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-foreground"
            onClick={() => {
              setEditTarget(r);
              setEditValue(String(r.currValue));
            }}
            title={t("Edit reading")}
            aria-label={t("Edit reading")}
          >
            <Pencil className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-destructive hover:text-destructive"
            onClick={async () => {
              try {
                await removeReading({ id: r._id });
                toast.success(t("Reading removed"));
              } catch (e) {
                toast.error(friendlyError(e, t("Failed")));
              }
            }}
            title={t("Delete reading")}
            aria-label={t("Delete reading")}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];
  const visibleColumns = canEnter ? columns : columns.filter((column) => column.key !== "actions");

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            <Gauge className="size-6 text-primary" /> {t("Meter readings")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t("Record kWh per consumption switch. kWh = current − previous value.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-self-end">
          <Button asChild variant="outline">
            <Link to="/app/readings/worksheet">
              <FileSpreadsheet className="size-4" /> {t("Excel worksheet")}
            </Link>
          </Button>
          {canEnter && <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" /> {t("Record reading")}
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader><DialogTitle>{t("Record reading")}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="reading-year">{t("Year")}</Label>
                    <Input
                      type="number"
                      id="reading-year"
                      maxLength={4}
                      value={selYear}
                      onChange={(e) => setSelYear(Number(e.target.value))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reading-month">{t("Month")}</Label>
                    <Select
                      value={String(selMonth)}
                      onValueChange={(v) => setSelMonth(Number(v))}
                    >
                      <SelectTrigger id="reading-month"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MONTH_NAMES.map((m, i) => (
                          <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reading-switch-search">{t("Switch (consumption mode)")}</Label>
                  <Input
                    id="reading-switch-search"
                    value={switchSearch}
                    onChange={(event) => setSwitchSearch(event.target.value)}
                    placeholder={t("Search switch code…")}
                  />
                  {form.switchId && (
                    <p className="text-xs text-muted-foreground">
                      {selectedSwitchOption ? `${selectedSwitchOption.code} — ${selectedSwitchOption.clientName}` : form.switchId}
                    </p>
                  )}
                  {switchSearch.trim().length >= 2 && (
                    <div className="max-h-40 overflow-y-auto rounded-md border">
                      {(switchOptions ?? []).map((option: SwitchOption) => (
                        <button
                          key={option._id}
                          type="button"
                          className="block w-full px-3 py-2 text-left text-sm hover:bg-accent"
                          onClick={() => {
                            setForm((current) => ({ ...current, switchId: option._id }));
                            setSelectedSwitchOption(option);
                          }}
                        >
                          <span className="font-mono">{option.code}</span> — {option.clientName}
                        </button>
                      ))}
                      {switchOptions?.length === 0 && (
                        <p className="px-3 py-2 text-sm text-muted-foreground">{t("No active consumption switches found.")}</p>
                      )}
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reading-current">{t("Current meter value")}</Label>
                  <Input
                    type="number"
                    id="reading-current"
                    maxLength={LIMITS.numeric}
                    value={form.currValue}
                    onChange={(e) => setForm({ ...form, currValue: e.target.value })}
                    placeholder="10370"
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  disabled={!form.switchId || form.currValue === ""}
                  onClick={async () => {
                    try {
                      if (!form.switchId) return;
                      await recordReading({
                        switchId: form.switchId,
                        year: selYear,
                        month: selMonth,
                        currValue: Number(form.currValue),
                      });
                      toast.success(t("Reading recorded"));
                      setOpen(false);
                      setForm({ switchId: "", currValue: "" });
                      setSwitchSearch("");
                      setSelectedSwitchOption(null);
                    } catch (e) {
                      toast.error(friendlyError(e, t("Failed")));
                    }
                  }}
                >
                  {t("Save reading")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>}
        </div>

        {/* Edit reading dialog */}
        <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="size-4 text-primary" /> {t("Edit reading")}
              </DialogTitle>
            </DialogHeader>
            {editTarget && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {editTarget.switchCode} ·{" "}
                  {MONTH_NAMES[editTarget.month - 1]} {editTarget.year} · {t("prev")}{" "}
                  {editTarget.prevValue.toLocaleString()}
                </p>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-reading-value">{t("New current meter value")}</Label>
                  <Input
                    id="edit-reading-value"
                    type="number"
                    maxLength={LIMITS.numeric}
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("kWh is recalculated automatically. Editing marks the reading as manual.")}
                </p>
              </div>
            )}
            <DialogFooter>
              <Button
                disabled={editValue === "" || Number.isNaN(Number(editValue))}
                onClick={async () => {
                  if (!editTarget) return;
                  try {
                    await updateReading({
                      id: editTarget._id,
                      currValue: Number(editValue),
                    });
                    toast.success(t("Reading updated"));
                    setEditTarget(null);
                  } catch (e) {
                    toast.error(friendlyError(e, t("Update failed")));
                  }
                }}
              >
                {t("Save changes")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Period selector */}
      <div className="flex gap-2">
        <Select value={String(month)} onValueChange={(v) => period.setMonth(Number(v))}>
          <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            {MONTH_NAMES.map((m, i) => (
              <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="number"
          className="w-24"
          maxLength={4}
          value={year}
          onChange={(e) => period.setYear(Number(e.target.value))}
        />
      </div>

      {readingPage === undefined ? (
        <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
      ) : (
        <div className="rounded-2xl border bg-card p-4 shadow-sm">
          <DataTable
            columns={visibleColumns}
            rows={readings}
            rowKey={(r) => r._id}
            pageSize={pageSize}
            pageSizeChoices={[25, 50, 100]}
            maxPageSize={100}
            totalRecordCount={debouncedSearch || sort ? undefined : readingCount?.totalRecordCount}
            isLoading={readingPage === undefined}
            cursorNavigation={{
              pageNumber: activeCursor.pageIndex + 1,
              canPrevious: activeCursor.pageIndex > 0,
              canNext: Boolean(readingPage && !readingPage.isDone),
              onPrevious: () => setCursorState((state) =>
                getPreviousCursorPageState(state, queryKey),
              ),
              onNext: () => {
                if (!readingPage || readingPage.isDone) return;
                setCursorState((state) =>
                  getNextCursorPageState(state, queryKey, readingPage.continueCursor),
                );
              },
              onPageSizeChange: setPageSize,
            }}
            serverSearch={Boolean(search.trim())}
            serverSort
            onServerSortChange={(key, direction) => {
              switch (key) {
                case "switch":
                case "client":
                case "prev":
                case "curr":
                case "kwh":
                case "via":
                  setSort({ key, direction });
                  break;
              }
            }}
            onSearchChange={setSearch}
            searchPlaceholder={t("Search switch or client…")}
            emptyState={
              <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                <Gauge className="size-6" />
                {t("No readings for this period.")}
              </span>
            }
          />
        </div>
      )}

    </div>
  );
}
