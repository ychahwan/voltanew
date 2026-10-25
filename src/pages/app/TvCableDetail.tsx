import { useQuery } from "convex/react";
import type { ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Cable, History, Tv } from "lucide-react";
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

export default function TvCableDetail() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { t } = useLanguage();
  const cable = useQuery(api.network.getTvCable, id ? { id } : "skip");
  const settings = useQuery(api.settings.get, {});
  const canViewClient =
    user?.role === ROLES.TENANT_ADMIN || user?.role === ROLES.OFFICE_OPERATOR;
  const currency = settings?.currency ?? "USD";

  if (!id || cable === null) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t("Cable not found.")}</p>
        <Button asChild variant="outline"><Link to="/app/network"><ArrowLeft className="mr-2 size-4" />{t("Back to network")}</Link></Button>
      </div>
    );
  }
  if (cable === undefined) {
    return <p className="py-16 text-center text-sm text-muted-foreground" role="status">{t("Loading…")}</p>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5">
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" size="icon" aria-label={t("Back to network")}><Link to="/app/network"><ArrowLeft className="size-4" /></Link></Button>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><Cable className="size-6 text-sky-600" />{t("TV Cable {code}", { code: cable.code })}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("Cable details and history")}</p>
        </div>
      </div>

      <Tabs defaultValue={searchParams.get("tab") === "history" ? "history" : "details"} className="space-y-4">
        <TabsList>
          <TabsTrigger value="details">{t("Details")}</TabsTrigger>
          <TabsTrigger value="history"><History className="mr-1.5 size-4" />{t("History")}</TabsTrigger>
        </TabsList>
        <TabsContent value="details">
          <Card>
            <CardHeader><CardTitle>{t("Cable configuration")}</CardTitle></CardHeader>
            <CardContent className="grid min-w-0 grid-cols-1 gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <Info label={t("Code")} value={<span className="font-mono">{cable.code}</span>} />
              <Info label={t("Status")} value={<Badge variant="outline">{t(cable.status)}</Badge>} />
              <Info label={t("Pricing mode")} value={t(cable.priceMode ?? "official")} />
              <Info label={t("Price")} value={cable.priceMode === "percent" ? t("{percent}% of official", { percent: cable.percentOf ?? 100 }) : cable.price !== undefined ? fmtMoney(cable.price, currency) : t("Official price")} />
              <Info label={t("Billing")} value={cable.waived ? <Badge className="border-0 bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300">{t("Waived — excluded from billing")}</Badge> : t("Billed monthly")} />
              <Info label={t("Cabinet")} value={<Link className="inline-flex items-center gap-1 text-primary hover:underline" to={`/app/cabinets/${cable.cabinetId}`}><Tv className="size-4" />{cable.cabinetCode ?? String(cable.cabinetId)}</Link>} />
              <Info label={t("Client")} value={canViewClient && cable.clientName ? <Link className="text-primary hover:underline" to={`/app/clients/${cable.clientId}`}>{cable.clientName}</Link> : cable.clientName ?? String(cable.clientId)} />
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="history">
          <HistoryTimeline entity="tvCables" entityId={cable._id} title={t("TV cable history")} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0 space-y-1"><p className="text-xs text-muted-foreground">{label}</p><div className="break-words font-medium">{value}</div></div>;
}
