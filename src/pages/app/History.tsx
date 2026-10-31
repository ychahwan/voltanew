import { usePaginatedQuery, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { friendlyError } from "@/lib/auth-error";
import { History, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/DataTable";
import { useLanguage } from "@/lib/i18n";

type PriceChange = FunctionReturnType<typeof api.events.settingsChangesPage>["page"][number];

/** Filter kinds derived from the audit summary prefixes written by settings.update. */
const KIND_OPTIONS = [
  { value: "kwh", label: "Price per kWh", prefix: "Price per kWh" },
  { value: "cable", label: "Default cable price", prefix: "Default cable price" },
  { value: "usdlbp", label: "USD → LBP rate", prefix: "USD → LBP" },
  { value: "tva", label: "TVA", prefix: "TVA" },
  { value: "fixed", label: "Fixed cost per switch", prefix: "Fixed cost per switch" },
  {
    value: "switchtypes",
    label: "Switch types and fixed prices",
    prefix: "Switch types and fixed prices",
  },
] as const;

/** Group a "Name: old → new unit" summary into (name, from, to). */
function parseChange(summary: string): { name: string; from: string; to: string } {
  const idx = summary.indexOf(": ");
  const name = idx >= 0 ? summary.slice(0, idx) : "Change";
  const rest = idx >= 0 ? summary.slice(idx + 2) : summary;
  const arrow = rest.split(" → ");
  return { name, from: arrow[0] ?? "", to: arrow[1] ?? "" };
}

/** Predefined accent per change kind — matches the app's badge vocabulary. */
function kindClasses(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("kwh"))
    return "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300";
  if (n.includes("lbp") || n.includes("usd"))
    return "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300";
  if (n.includes("tva"))
    return "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300";
  return "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
}

function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(ts).toLocaleDateString();
}

export default function HistoryPage() {
  const { t } = useLanguage();
  const eventPages = usePaginatedQuery(
    api.events.settingsChangesPage,
    {},
    { initialNumItems: 50 },
  );
  const eventCount = useQuery(api.events.settingsChangesCount, {});
  const events = eventPages.results;
  const removeMany = useMutation(api.events.removeMany);
  const removeAll = useMutation(api.events.removeAll);

  const [kind, setKind] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    if (!kind) return events ?? [];
    const prefix = KIND_OPTIONS.find((k) => k.value === kind)?.prefix;
    return (events ?? []).filter((e) => e.summary.startsWith(prefix ?? ""));
  }, [events, kind]);

  const deleteSelected = async () => {
    if (selected.length === 0) return;
    setDeleting(true);
    try {
      const availableIds = new Set<string>((events ?? []).map((event) => event._id));
      const ids = selected.filter(
        (id): id is PriceChange["_id"] => availableIds.has(id),
      );
      if (ids.length === 0) {
        setSelected([]);
        return;
      }
      const res = await removeMany({ ids });
      toast.success(t("Deleted {count} history entry(ies)", { count: res.removed }));
      setSelected([]);
      setResetKey((k) => k + 1);
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setDeleting(false);
    }
  };

  const deleteAll = async (scope: "all" | "filtered") => {
    setDeleting(true);
    try {
      const type = scope === "all" ? undefined : "settings.price_changed";
      const res = await removeAll({ type });
      toast.success(t("Deleted {count} history entry(ies)", { count: res.removed }));
      setSelected([]);
      setResetKey((k) => k + 1);
    } catch (e) {
      toast.error(friendlyError(e, t("Delete failed")));
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<PriceChange>[] = [
    {
      key: "name",
      header: t("Setting"),
      value: (e) => parseChange(e.summary).name,
      render: (e) => {
        const { name } = parseChange(e.summary);
        return (
          <Badge className={`gap-1 border-0 ${kindClasses(name)}`}>{name}</Badge>
        );
      },
    },
    {
      key: "from",
      header: t("Old value"),
      value: (e) => parseChange(e.summary).from,
      render: (e) => (
        <span className="text-sm text-muted-foreground line-through decoration-muted-foreground/40">
          {parseChange(e.summary).from}
        </span>
      ),
    },
    {
      key: "to",
      header: t("New value"),
      value: (e) => parseChange(e.summary).to,
      render: (e) => (
        <span className="text-sm font-semibold">{parseChange(e.summary).to}</span>
      ),
    },
    {
      key: "actor",
      header: t("By"),
      value: (e) => e.actorName ?? "",
      render: (e) => (
        <span className="text-xs text-muted-foreground">
          {e.actorName ?? "system"}
        </span>
      ),
    },
    {
      key: "at",
      header: t("When"),
      align: "right",
      value: (e) => e.at,
      render: (e) => (
        <span
          className="text-xs text-muted-foreground"
          title={new Date(e.at).toLocaleString()}
        >
          {timeAgo(e.at)}
        </span>
      ),
    },
  ];

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
          <History className="size-6 text-primary" /> {t("History")}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("Every change to billing prices and switch fixed-cost catalogs — who changed them and when.")}
        </p>
      </div>

      <Card className="card-layered rounded-2xl">
        <CardContent className="space-y-3 p-4">
          {/* Toolbar: kind filter + delete actions */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("Filter by change type")}
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                setSelected([]);
                setResetKey((k) => k + 1);
              }}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <option value="">{t("All changes")}</option>
              {KIND_OPTIONS.map((k) => (
                <option key={k.value} value={k.value}>{t(k.label)}</option>
              ))}
            </select>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              {selected.length > 0 && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={deleting}
                      data-testid="history-delete-selected"
                    >
                      <Trash2 className="size-4" />
                      {t("Delete selected ({count})", { count: selected.length })}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("Delete {count} history entry(ies)?", { count: selected.length })}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("This permanently removes the selected records from the history. It cannot be undone.")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                      <AlertDialogAction onClick={deleteSelected}>
                        {t("Delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {(events ?? []).length > 0 && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" disabled={deleting}>
                      <X className="size-4" /> {t("Clear")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {kind
                          ? t("Clear the entire price-change history?")
                          : t("Clear ALL history?")}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {kind
                          ? t("This permanently removes every price-change record ({count} shown). It cannot be undone.", { count: filtered.length })
                          : t("This permanently removes every history record — price changes, task events, client updates and all other activity. It cannot be undone.")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        onClick={() => deleteAll(kind ? "filtered" : "all")}
                      >
                        {t("Delete everything")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          </div>

      {eventPages.status === "LoadingFirstPage" ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("Loading history…")}
            </p>
          ) : (
            <>
              <DataTable
                columns={columns}
                rows={filtered}
                rowKey={(e) => e._id}
                pageSize={50}
                maxPageSize={50}
                totalRecordCount={kind ? undefined : eventCount?.totalRecordCount}
                hasMoreRows={eventPages.status === "CanLoadMore"}
                isLoadingMore={eventPages.status === "LoadingMore"}
                onLoadMore={(pageSize) => eventPages.loadMore(pageSize)}
                searchPlaceholder={t("Search changes…")}
                selectable
                onSelectionChange={setSelected}
                selectionResetKey={resetKey}
                emptyState={
                  <span className="flex flex-col items-center gap-2 py-6 text-sm text-muted-foreground">
                    <History className="size-6" />
                    {t("No price changes recorded yet — saving a new billing price or switch catalog will show up here.")}
                  </span>
                }
              />
              {events.length > 0 && (
                <p className="mt-3 text-center text-xs text-muted-foreground">
                  {eventCount?.totalRecordCount !== undefined
                    ? t("Showing {loaded} of {total} price-change history entries", { loaded: events.length, total: eventCount.totalRecordCount })
                    : t("Showing {count} loaded price-change history entries; exact total exceeds the safe count limit.", { count: events.length })}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
