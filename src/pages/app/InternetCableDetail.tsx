import { useQuery } from "convex/react";
import type { ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, BadgePercent, Globe, History } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ROLES } from "@/convex/schema";
import { useAuth } from "@/hooks/use-auth";
import { useLanguage } from "@/lib/i18n";
import { fmtMoney } from "@/lib/format";
import { HistoryTimeline } from "@/components/HistoryTimeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CABLE_STATUS_STYLE } from "./network/network-types";

export default function InternetCableDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { t } = useLanguage();
  const cable = useQuery(api.internet.getCable, id ? { id } : "skip");
  const settings = useQuery(api.settings.get, {});
  const canViewClient =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.OFFICE_OPERATOR;
  const currency = settings?.currency ?? "USD";

  if (!id || cable === null) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t("Cable not found.")}
        </p>
        <Button asChild variant="outline">
          <Link to="/app/network">
            <ArrowLeft className="mr-2 size-4" />
            {t("Back to network")}
          </Link>
        </Button>
      </div>
    );
  }
  if (cable === undefined) {
    return (
      <p
        className="py-16 text-center text-sm text-muted-foreground"
        role="status"
      >
        {t("Loading…")}
      </p>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5">
      <div className="flex items-center gap-3">
        <Button
          asChild
          variant="outline"
          size="icon"
          aria-label={t("Back to network")}
        >
          <Link to="/app/network">
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Globe className="size-6 text-primary" />
            {t("Internet cable {code}", { code: cable.code })}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Cable details and history")}
          </p>
        </div>
      </div>

      <Tabs
        defaultValue={
          searchParams.get("tab") === "history" ? "history" : "details"
        }
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="details">{t("Details")}</TabsTrigger>
          <TabsTrigger value="history">
            <History className="mr-1.5 size-4" />
            {t("History")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("Cable configuration")}</CardTitle>
            </CardHeader>
            <CardContent className="grid min-w-0 grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <Info
                label={t("Code")}
                value={<span className="font-mono">{cable.code}</span>}
              />
              <Info
                label={t("Status")}
                value={
                  <span className="inline-flex items-center gap-1.5">
                    <Badge
                      className={`border-0 ${CABLE_STATUS_STYLE[cable.status]}`}
                    >
                      {t(cable.status)}
                    </Badge>
                    {cable.waived && (
                      <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                        <BadgePercent className="size-3" /> {t("waived")}
                      </Badge>
                    )}
                  </span>
                }
              />
              <Info
                label={t("Plan")}
                value={
                  cable.planName
                    ? `${cable.planName}${cable.allowanceGb != null ? ` · ${cable.allowanceGb} GB` : ""}`
                    : "—"
                }
              />
              <Info
                label={t("Price")}
                value={
                  cable.monthlyPrice !== null
                    ? fmtMoney(cable.monthlyPrice, currency)
                    : "—"
                }
              />
              <Info
                label={t("Activation date")}
                value={cable.activationDate}
              />
              <Info
                label={t("Billing")}
                value={
                  cable.waived ? (
                    <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">
                      {t("Waived — excluded from billing")}
                    </Badge>
                  ) : (
                    t("Billed monthly")
                  )
                }
              />
              <Info
                label={t("Cabinet")}
                value={
                  <Link
                    className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
                    to={`/app/cabinets/${cable.cabinetId}`}
                  >
                    <Globe className="size-4" />
                    {cable.cabinetCode ?? String(cable.cabinetId)}
                  </Link>
                }
              />
              <Info
                label={t("Client")}
                value={
                  canViewClient && cable.clientName ? (
                    <Link
                      className="text-primary hover:underline"
                      to={`/app/clients/${cable.clientId}`}
                    >
                      {cable.clientName}
                    </Link>
                  ) : (
                    (cable.clientName ?? String(cable.clientId))
                  )
                }
              />
            </CardContent>
          </Card>

          {cable.planHistory.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Scheduled plan changes")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {cable.planHistory.map((entry) => (
                  <div
                    key={entry.effectiveMonth}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2"
                  >
                    <span className="font-mono text-xs text-muted-foreground">
                      {entry.effectiveMonth}
                    </span>
                    <span className="font-medium">
                      {entry.planName ?? t("Unavailable")}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </TabsContent>
        <TabsContent value="history">
          <HistoryTimeline
            entity="internetCables"
            entityId={cable._id}
            title={t("Internet cable history")}
          />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="break-words font-medium">{value}</div>
    </div>
  );
}
