import { useQuery } from "convex/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { useLanguage } from "@/lib/i18n";
import { STAT_KEYS, type TenantStatsResult } from "./types";

/** Loads per-table counts for one tenant (backend enforces platform admin). */
export function TenantStats({ tenantId }: { tenantId: Id<"tenants"> }) {
  const { t } = useLanguage();
  const stats: TenantStatsResult | undefined = useQuery(api.tenantAdmin.stats, {
    tenantId,
  });

  if (stats === undefined) {
    return <p className="py-4 text-sm text-muted-foreground">Loading…</p>;
  }
  if (stats === null) {
    return (
      <p className="py-4 text-sm text-muted-foreground">Tenant not found.</p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 py-1">
      {STAT_KEYS.map((key) => (
        <div
          key={key}
          className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-1.5 text-sm"
        >
          <span className="text-muted-foreground">{key}</span>
          <span className="font-medium tabular-nums">
            {stats.counts[key] === "500+"
              ? t("500+")
              : stats.counts[key] === null
                ? t("Unavailable")
                : (stats.counts[key] ?? 0).toLocaleString()}
          </span>
        </div>
      ))}
    </div>
  );
}
