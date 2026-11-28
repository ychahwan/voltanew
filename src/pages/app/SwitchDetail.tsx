import { usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link, useParams, useSearchParams } from "react-router";
import type { ReactNode } from "react";
import { ArrowLeft, Cable, Gauge, History, Zap } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ROLES } from "@/convex/schema";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { switchTypeLabels } from "@/lib/switch-types";
import { fmtMoney, MONTH_NAMES } from "@/lib/format";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { StatusBadge } from "@/components/StatusBadge";
import { SwitchDetailsDialog } from "@/components/SwitchDetailsDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/DataTable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Reading = FunctionReturnType<typeof api.readings.forSwitchPage>["page"][number];

export default function SwitchDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { t } = useLanguage();
  const sw = useQuery(api.network.getSwitch, id ? { id } : "skip");
  const settings = useQuery(api.settings.get, {});
  const readingPages = usePaginatedQuery(
    api.readings.forSwitchPage,
    sw ? { switchId: sw._id } : "skip",
    { initialNumItems: 25 },
  );
  const canManageNetwork =
    user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN ||
    user?.role === ROLES.OFFICE_OPERATOR;
  const isAdmin =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.PLATFORM_ADMIN;
  const canViewClient =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.OFFICE_OPERATOR;
  const typeOptions = switchTypeLabels(settings?.switchTypes ?? []);
  const editableTypeOptions = sw && !typeOptions.includes(sw.type)
    ? [...typeOptions, sw.type]
    : typeOptions;
  const currency = settings?.currency ?? "USD";
  const readings = readingPages.results ?? [];

  if (!id || sw === null) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("Switch not found.")}</p>
        <Button asChild variant="outline">
          <Link to="/app/network"><ArrowLeft className="size-4 rtl:rotate-180" />{t("Back to network")}</Link>
        </Button>
      </div>
    );
  }
  if (sw === undefined) {
    return <p className="py-16 text-center text-sm text-muted-foreground" role="status">{t("Loading…")}</p>;
  }

  const readingColumns: Column<Reading>[] = [
    { key: "period", header: t("Period"), value: (row) => `${row.year}-${String(row.month).padStart(2, "0")}`, render: (row) => `${MONTH_NAMES[row.month - 1]} ${row.year}` },
    { key: "previous", header: t("Previous"), align: "right", value: (row) => row.prevValue, render: (row) => row.prevValue.toLocaleString() },
    { key: "current", header: t("Current"), align: "right", value: (row) => row.currValue, render: (row) => row.currValue.toLocaleString() },
    { key: "consumption", header: t("Consumption"), align: "right", value: (row) => row.kwh, render: (row) => `${row.kwh} kWh` },
    { key: "source", header: t("Source"), value: (row) => row.via, render: (row) => row.via === "ai" ? <Badge variant="outline">AI</Badge> : t("Manual") },
  ];

  return (
    <main className="mx-auto w-full min-w-0 max-w-7xl space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Button asChild variant="outline" size="icon" className="shrink-0">
            <Link to="/app/network" aria-label={t("Back to network")}><ArrowLeft className="size-4 rtl:rotate-180" /></Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="flex min-w-0 items-center gap-2 text-2xl font-semibold tracking-tight"><Zap aria-hidden="true" className="size-6 shrink-0 text-primary" /><span className="wrap-anywhere">{t("Switch {code}", { code: sw.code })}</span></h1>
              <StatusBadge status={sw.status} prominent={sw.status === "archived"} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{t("Switch details and history")}</p>
          </div>
        </div>
        {canManageNetwork && (
          <SwitchDetailsDialog
            switchId={sw._id}
            open
            canManage
            typeOptions={editableTypeOptions}
            currency={currency}
            onOpenChange={() => undefined}
            pageEditTrigger
          />
        )}
      </div>

      <Tabs defaultValue={searchParams.get("tab") === "history" ? "history" : "details"} className="space-y-4">
        <div className="min-w-0 overflow-x-auto">
          <TabsList className="h-9 w-fit max-w-none p-1">
            <TabsTrigger value="details">{t("Details")}</TabsTrigger>
            <TabsTrigger value="readings" className="gap-1.5"><Gauge className="size-4" />{t("Readings")}</TabsTrigger>
            <TabsTrigger value="history" className="gap-1.5"><History className="size-4" />{t("History")}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="details">
          <Card className="min-w-0 gap-4 rounded-xl py-4 shadow-none">
            <CardHeader><CardTitle className="text-base">{t("Switch configuration")}</CardTitle></CardHeader>
            <CardContent className="grid min-w-0 grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <Info label={t("Code")} value={<span className="font-mono">{sw.code}</span>} />
              <Info label={t("Cable code")} value={<span className="inline-flex items-center gap-1"><Cable className="size-4" />{sw.cableCode}</span>} />
              <Info label={t("Type")} value={sw.type} />
              <Info label={t("Billing")} value={sw.billingMode === "consumption" ? t("By consumption") : t("Fixed sum")} />
              <Info label={t("Pricing")} value={sw.priceMode === "fixed" && sw.price !== undefined ? fmtMoney(sw.price, currency) : sw.priceMode === "percent" ? t("{percent}% of official", { percent: sw.percentOf ?? 100 }) : t("Official price")} />
              <Info label={t("Cabinet")} value={<Link className="text-primary hover:underline" to={`/app/cabinets/${sw.cabinetId}`}>{sw.cabinetCode ?? String(sw.cabinetId)}</Link>} />
              <Info label={t("Client")} value={canViewClient && sw.clientName ? <Link className="text-primary hover:underline" to={`/app/clients/${sw.clientId}`}>{sw.clientName}</Link> : sw.clientName ?? String(sw.clientId)} />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="readings">
          <DataTable
            columns={readingColumns}
            rows={readings}
            rowKey={(row) => row._id}
            pageSize={25}
            maxPageSize={25}
            isLoading={readingPages.status === "LoadingFirstPage"}
            hasMoreRows={readingPages.status === "CanLoadMore"}
            isLoadingMore={readingPages.status === "LoadingMore"}
            onLoadMore={(pageSize) => readingPages.loadMore(pageSize)}
          />
        </TabsContent>
        <TabsContent value="history">
          <HistoryTimeline entity="switches" entityId={sw._id} title={t("Switch history")} canClear={isAdmin} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 space-y-1"><p className="text-xs text-muted-foreground">{label}</p><div className="break-words font-medium">{value}</div></div>;
}
