import { InternetServices } from "@/pages/app/network/internet-services";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Link } from "react-router";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import { fmtMoney } from "@/lib/format";
import { useLanguage } from "@/lib/i18n";
import {
  AlertTriangle,
  ArrowUpRight,
  Gauge,
  MapPin,
  Tv,
  UserRound,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Side panel opened by clicking a cabinet in the topology tree (or map
 * lists): shows every TV cable and electricity switch served by that
 * cabinet, with the client each one belongs to and the latest reading.
 */
export function CabinetNetworkSheet({
  cabinetId,
  open,
  onOpenChange,
  /** cabinet id of the page the sheet is opened from — hides the redundant
   *  "Open full cabinet details" button when already on that page */
  isCurrent,
}: {
  cabinetId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isCurrent?: string;
}) {
  const { t } = useLanguage();
  const data = useQuery(
    api.cabinets.detailHeader,
    open && cabinetId ? { id: cabinetId } : "skip",
  );
  const cab = data?.cabinet;
  const switchPages = usePaginatedQuery(
    api.cabinets.switchesPage,
    cab?.kind === "electricity" ? { cabinetId: cab._id } : "skip",
    { initialNumItems: 20 },
  );
  const cablePages = usePaginatedQuery(
    api.cabinets.cablesPage,
    cab?.kind === "tv" ? { cabinetId: cab._id } : "skip",
    { initialNumItems: 20 },
  );
  const settings = useQuery(api.settings.get, {});
  const switches = switchPages.results;
  const cables = cablePages.results;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="pb-2">
          <SheetTitle className="flex items-center gap-2">
            {cab ? (
              cab.kind === "internet" ? (
                <span className="text-violet-500">NET</span>
              ) : cab.kind === "tv" ? (
                <Tv className="size-4 text-sky-500" />
              ) : (
                <Zap className="size-4 text-amber-500" />
              )
            ) : null}
            <span className="font-mono">{cab?.code ?? "…"}</span>
            {cab && (
              <Badge className={`border-0 ${CABINET_STATUS_STYLE[cab.status]}`}>
                {cab.status}
              </Badge>
            )}
          </SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2">
            <span>{cab?.name ?? "Loading cabinet…"}</span>
            {cab?.zone && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3" /> {cab.zone}
              </span>
            )}
          </SheetDescription>
        </SheetHeader>

        {data === undefined ? (
          <p className="px-4 py-8 text-sm text-muted-foreground">Loading…</p>
        ) : data === null ? (
          <p className="px-4 py-8 text-sm text-muted-foreground">
            Cabinet unavailable.
          </p>
        ) : (
          <div className="flex-1 space-y-4 px-4 pb-6">
            {cab?.kind === "internet" && (
              <InternetServices canManage={false} cabinetId={cab._id} />
            )}
            {/* ── Switches (electricity cabinets) ── */}
            {cab?.kind === "electricity" && (
              <section className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Zap className="size-4 text-amber-500" /> Switches (
                  {switches.length})
                </h3>
                {switchPages.status === "LoadingFirstPage" ? (
                  <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">
                    {t("Loading switches…")}
                  </p>
                ) : switches.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">
                    No electricity switches on this cabinet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {switches.map((s) => (
                      <div
                        key={s._id}
                        className="rounded-lg border bg-card px-3 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-mono text-xs font-semibold">
                              {s.code}
                            </span>
                            <Badge
                              variant="secondary"
                              className="shrink-0 border-0 text-[10px]"
                            >
                              {s.type}
                            </Badge>
                          </span>
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center gap-1 text-[10px] font-medium",
                              s.status === "active"
                                ? "text-emerald-600 dark:text-emerald-400"
                                : s.status === "suspended"
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-muted-foreground",
                            )}
                          >
                            {s.status === "suspended" && (
                              <AlertTriangle className="size-3" />
                            )}
                            {s.status === "active"
                              ? "active"
                              : s.status === "suspended"
                                ? "not functioning"
                                : "archived"}
                          </span>
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <UserRound className="size-3" /> {s.clientName}
                          </span>
                          <span>
                            · {s.billingMode === "fixed" ? "Fixed" : "Per kWh"}
                          </span>
                          {s.latestReading && (
                            <span className="inline-flex items-center gap-1">
                              <Gauge className="size-3" />
                              {s.latestReading.kwh} kWh ({s.latestReading.month}
                              /{s.latestReading.year})
                            </span>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {switchPages.status !== "LoadingFirstPage" && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CursorPaginationSummary
                      recordCount={switches.length}
                      pageSize={20}
                      hasMore={switchPages.status !== "Exhausted"}
                      label={t("Switches")}
                    />
                    {(switchPages.status === "CanLoadMore" ||
                      switchPages.status === "LoadingMore") && (
                      <CursorNextButton
                        size="sm"
                        loading={switchPages.status === "LoadingMore"}
                        onClick={() => switchPages.loadMore(20)}
                      />
                    )}
                  </div>
                )}
              </section>
            )}

            {/* ── TV cables (TV cabinets only — an electricity cabinet has none) ── */}
            {cab?.kind === "tv" && (
              <>
                <section className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                    <Tv className="size-4 text-sky-500" /> TV cables (
                    {cables.length})
                  </h3>
                  {cablePages.status === "LoadingFirstPage" ? (
                    <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">
                      {t("Loading cables…")}
                    </p>
                  ) : cables.length === 0 ? (
                    <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">
                      No TV cables on this cabinet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {cables.map((c) => (
                        <div
                          key={c._id}
                          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-mono text-xs font-semibold">
                              {c.code}
                            </span>
                            <span className="truncate text-[11px] text-muted-foreground">
                              {c.clientName}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            {c.price != null && (
                              <span className="text-[11px] text-muted-foreground">
                                {fmtMoney(c.price, settings?.currency ?? "USD")}
                              </span>
                            )}
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 text-[10px] font-medium",
                                c.status === "active"
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : c.status === "suspended"
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-muted-foreground",
                              )}
                            >
                              {c.status === "suspended" && (
                                <AlertTriangle className="size-3" />
                              )}
                              {c.status === "active"
                                ? "active"
                                : c.status === "suspended"
                                  ? "not functioning"
                                  : "archived"}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {cablePages.status !== "LoadingFirstPage" && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CursorPaginationSummary
                        recordCount={cables.length}
                        pageSize={20}
                        hasMore={cablePages.status !== "Exhausted"}
                        label={t("TV cables")}
                      />
                      {(cablePages.status === "CanLoadMore" ||
                        cablePages.status === "LoadingMore") && (
                        <CursorNextButton
                          size="sm"
                          loading={cablePages.status === "LoadingMore"}
                          onClick={() => cablePages.loadMore(20)}
                        />
                      )}
                    </div>
                  )}
                </section>
              </>
            )}

            {/* Both kinds empty → say so explicitly instead of two "0" sections */}
            {cab &&
              cab.kind !== "internet" &&
              (cab.kind === "tv" ? cables : switches).length === 0 &&
              (cab.kind === "tv" ? switches : cables).length === 0 && (
                <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
                  Nothing attached to this cabinet yet — no switches, no cables.
                </p>
              )}

            {/* Hidden when already on that cabinet's page (button would be a
                no-op link to the current URL, which read as "broken"). */}
            {cabinetId && cabinetId !== isCurrent && (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => onOpenChange(false)}
              >
                <Link to={`/app/cabinets/${cabinetId}`}>
                  Open full cabinet details{" "}
                  <ArrowUpRight className="ml-1 size-3.5" />
                </Link>
              </Button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
