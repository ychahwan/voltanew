import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { fmtMoney } from "@/lib/format";
import { sumAmountsInCurrency } from "@/lib/billing";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { Cable, ReceiptText, Zap } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { MetricCard } from "./parts";
import type { TooltipPayloadItem } from "./format";

export default function CustomerOverview() {
  const { t: tr } = useLanguage();
  const profile = useQuery(api.clients.myProfile, {});
  const client = profile && "client" in profile ? profile.client : null;
  const profileUnavailable =
    profile !== null && profile !== undefined && "unavailable" in profile;
  const canonicalBalance = useQuery(
    api.clients.balance,
    client ? { clientId: client._id } : "skip",
  );
  const settings = useQuery(api.settings.get, {});
  const currency = settings?.currency ?? "USD";

  const recentConsumption = useQuery(
    api.readings.recentConsumption,
    client ? { clientId: client._id } : "skip",
  );

  if (profile === undefined)
    return <p className="text-sm text-muted-foreground">{tr("Loading…")}</p>;
  if (!client) {
    return (
      <Card className="card-layered rounded-2xl">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          {tr(
            "Your account is not linked to a client record yet. Please contact your operator.",
          )}
        </CardContent>
      </Card>
    );
  }

  const consumption =
    recentConsumption?.status === "available" ? recentConsumption.periods : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          icon={ReceiptText}
          label={tr("Balance due")}
          value={
            canonicalBalance === undefined || settings === undefined
              ? tr("Loading…")
              : canonicalBalance === null
                ? "—"
                : canonicalBalance.status === "available"
                  ? fmtMoney(
                      sumAmountsInCurrency(
                        canonicalBalance.byCurrency,
                        currency,
                        settings?.usdToLbpRate ?? 89_000,
                      ),
                      currency,
                    )
                  : tr("Balance unavailable")
          }
        />
        <MetricCard
          icon={Cable}
          label={tr("TV cables")}
          value={
            profileUnavailable
              ? tr("Unavailable")
              : String(
                  profile && "tvCableCount" in profile
                    ? profile.tvCableCount
                    : 0,
                )
          }
        />
        <MetricCard
          icon={Zap}
          label={tr("Switches")}
          value={
            profileUnavailable
              ? tr("Unavailable")
              : String(
                  profile && "switchCount" in profile ? profile.switchCount : 0,
                )
          }
        />
      </div>

      <Card className="card-layered rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="size-4 text-primary" />
            {tr("Your electricity consumption (kWh)")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {recentConsumption === undefined ? (
            <div className="flex h-[160px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
              {tr("Loading…")}
            </div>
          ) : recentConsumption.status === "unavailable" ? (
            <div className="flex h-[160px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
              {tr("Consumption history is too large to summarize safely.")}
            </div>
          ) : consumption.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
              {tr("No meter readings for your account yet.")}
            </div>
          ) : (
            <ChartContainer
              config={{ kwh: { label: tr("kWh"), color: "var(--chart-2)" } }}
              className="aspect-auto h-[200px] w-full"
            >
              <BarChart
                data={consumption}
                margin={{ left: 0, right: 8, top: 8 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  fontSize={12}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={40}
                  fontSize={11}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                  content={({
                    active,
                    payload,
                    label,
                  }: {
                    active?: boolean;
                    payload?: TooltipPayloadItem[];
                    label?: string | number;
                  }) =>
                    active && payload?.length ? (
                      <div className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-md">
                        <p className="font-medium">{label}</p>
                        <p className="text-muted-foreground">
                          {payload[0].value} {tr("kWh")}
                        </p>
                      </div>
                    ) : null
                  }
                />
                <Bar
                  dataKey="kwh"
                  fill="var(--chart-2)"
                  radius={[6, 6, 0, 0]}
                  barSize={36}
                />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
