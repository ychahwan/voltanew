import { usePaginatedQuery } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CABINET_STATUS_STYLE } from "@/lib/format";
import {
  CursorNextButton,
  CursorPaginationSummary,
} from "@/components/CursorNextButton";
import { useLanguage } from "@/lib/i18n";
import {
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  MapPin,
  PlugZap,
  Tv,
  Waypoints,
  Zap,
} from "lucide-react";
import type { TopologyCabinet } from "./cabinet-types";

/**
 * Dependency view: shows which cabinets feed which (cabinet 2 connected to
 * cabinet 1 …), as cards with upstream (fed-from) and downstream (feeds)
 * links, grouped by zone.
 */
export function CabinetConnections() {
  const { t } = useLanguage();
  const [collapsedZones, setCollapsedZones] = useState<Set<string>>(
    () => new Set(),
  );
  const cabinetPages = usePaginatedQuery(
    api.cabinets.topologyPage,
    {},
    { initialNumItems: 50 },
  );
  const cabinets = cabinetPages.results;
  const byId = new Map(cabinets.map((cabinet) => [cabinet._id, cabinet]));
  const childrenByParent = new Map<Id<"cabinets">, TopologyCabinet[]>();
  for (const cabinet of cabinets) {
    if (!cabinet.parentCabinetId) continue;
    const children = childrenByParent.get(cabinet.parentCabinetId) ?? [];
    children.push(cabinet);
    childrenByParent.set(cabinet.parentCabinetId, children);
  }
  const connections = cabinets.map((cabinet) => {
    const parent = cabinet.parentCabinetId
      ? byId.get(cabinet.parentCabinetId)
      : undefined;
    return {
      ...cabinet,
      parentId: cabinet.parentCabinetId ?? null,
      parentCode: parent?.code ?? null,
      parentName: parent?.name ?? null,
      parentLoaded: !cabinet.parentCabinetId || Boolean(parent),
      children: childrenByParent.get(cabinet._id) ?? [],
    };
  });

  if (cabinetPages.status === "LoadingFirstPage") {
    return (
      <p className="text-sm text-muted-foreground">
        {t("Loading connections…")}
      </p>
    );
  }

  const zones = [...new Set(connections.map((c) => c.zone ?? "—"))].sort();
  const roots = connections.filter((c) => !c.parentId);
  const allZonesCollapsed =
    zones.length > 0 && zones.every((zone) => collapsedZones.has(zone));

  const toggleZone = (zone: string) => {
    setCollapsedZones((current) => {
      const next = new Set(current);
      if (next.has(zone)) next.delete(zone);
      else next.add(zone);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t(
          "Distribution tree — which cabinet feeds which. {count} visible root cabinet(s) fed directly from the grid.",
          { count: roots.length },
        )}
      </p>
      {cabinetPages.status !== "Exhausted" && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {t(
            "This tree shows loaded cabinets only; upstream and downstream links may be incomplete until all pages are loaded.",
          )}
        </p>
      )}
      {cabinetPages.status === "Exhausted" &&
        connections.every((c) => !c.parentId && c.children.length === 0) && (
          <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {t(
              "No connections defined yet — edit a cabinet and pick “Connected from” to link it to its upstream cabinet.",
            )}
          </p>
        )}
      {zones.length > 1 && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setCollapsedZones(allZonesCollapsed ? new Set() : new Set(zones))
            }
          >
            {allZonesCollapsed
              ? t("Expand all zones")
              : t("Collapse all zones")}
          </Button>
        </div>
      )}
      {zones.map((zone) => (
        <section key={zone} className="space-y-3">
          <h3>
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md py-1 text-left text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-expanded={!collapsedZones.has(zone)}
              onClick={() => toggleZone(zone)}
            >
              {collapsedZones.has(zone) ? (
                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
              )}
              <MapPin className="size-4 text-primary" />{" "}
              {zone === "—" ? t("No zone") : zone}
              <span className="font-normal text-muted-foreground">
                ({connections.filter((c) => (c.zone ?? "—") === zone).length})
              </span>
            </button>
          </h3>
          {!collapsedZones.has(zone) && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {connections
                .filter((c) => (c.zone ?? "—") === zone)
                .map((c) => (
                  <Link
                    key={c._id}
                    to={`/app/cabinets/${c._id}`}
                    className="group rounded-xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="flex items-center gap-1.5 font-medium">
                          {c.kind === "tv" ? (
                            <Tv className="size-4 text-sky-500" />
                          ) : (
                            <Zap className="size-4 text-amber-500" />
                          )}
                          {c.name}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {c.code}
                        </p>
                      </div>
                      <Badge
                        className={`border-0 ${CABINET_STATUS_STYLE[c.status]}`}
                      >
                        {t(c.status)}
                      </Badge>
                    </div>
                    <div className="mt-3 space-y-1 text-xs">
                      {c.parentCode ? (
                        <p className="flex items-center gap-1 text-muted-foreground">
                          <ArrowDownUp className="size-3.5" /> {t("fed from")}{" "}
                          <span className="font-medium text-foreground">
                            {c.parentName} ({c.parentCode})
                          </span>
                        </p>
                      ) : !c.parentLoaded ? (
                        <p className="flex items-center gap-1 text-muted-foreground">
                          <ArrowDownUp className="size-3.5" />{" "}
                          {t("Upstream cabinet is outside the loaded pages")}
                        </p>
                      ) : (
                        <p className="flex items-center gap-1 text-muted-foreground">
                          <PlugZap className="size-3.5" />{" "}
                          {t("grid-fed root cabinet")}
                        </p>
                      )}
                      {c.children.length > 0 && (
                        <p className="flex items-center gap-1 text-muted-foreground">
                          <Waypoints className="size-3.5" /> {t("feeds")}{" "}
                          <span className="font-medium text-foreground">
                            {c.children.map((ch) => ch.code).join(", ")}
                          </span>
                        </p>
                      )}
                    </div>
                  </Link>
                ))}
            </div>
          )}
        </section>
      ))}
      {cabinetPages.status !== "Exhausted" && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <CursorPaginationSummary
            recordCount={connections.length}
            pageSize={50}
            hasMore
            label={t("Cabinets")}
          />
          <CursorNextButton
            onClick={() => cabinetPages.loadMore(50)}
            loading={cabinetPages.status === "LoadingMore"}
          />
        </div>
      )}
      {cabinetPages.status === "Exhausted" && (
        <div className="flex justify-center">
          <CursorPaginationSummary
            recordCount={connections.length}
            pageSize={50}
            hasMore={false}
            label={t("Cabinets")}
          />
        </div>
      )}
    </div>
  );
}
