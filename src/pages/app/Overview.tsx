import { useQuery, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePeriod } from "@/hooks/use-period";
import { formatAmountsByCurrency, fmtMoney, periodLabel } from "@/lib/format";
import { ROLES } from "@/convex/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChartContainer } from "@/components/ui/chart";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Cable,
  Boxes,
  HandCoins,
  KanbanSquare,
  ReceiptText,
  Users,
  Wallet,
  Zap,
  Activity,
  TrendingUp,
  PieChart as PieIcon,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  BarChart3,
  Clock,
} from "lucide-react";
import { Link } from "react-router";
import { useState } from "react";
import { useLanguage } from "@/lib/i18n";
import {
  OVERDUE_AGE_BAR,
  OVERDUE_AGE_LABEL,
} from "@/lib/bill-status";

// ── Chart helpers ─────────────────────────────────────────────────────────────

function fmtShortMoney(cents: number): string {
  const v = cents / 100;
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(v);
}

type TooltipPayloadItem = {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string;
  color?: string;
};

function MoneyTooltip({
  active,
  payload,
  label,
  currency,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
  currency: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-popover-foreground">{label}</p>
      {payload.map((p) => (
        <div key={String(p.dataKey)} className="flex items-center gap-2 py-0.5">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="capitalize text-muted-foreground">{p.name}:</span>
          <span className="font-medium tabular-nums">
            {fmtMoney(Number(p.value ?? 0), currency)}
          </span>
        </div>
      ))}
    </div>
  );
}

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
];

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Overview() {
  const { user } = useAuth();
  const { t: tr } = useLanguage();
  const role = user?.role;
  const { year, month, label } = usePeriod();
  const [seeding, setSeeding] = useState(false);
  const isCustomer = role === ROLES.CUSTOMER;
  const isAdmin = role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  // Role-scoped quick actions — only surface shortcuts the role can actually use
  const canManageClients = isAdmin || role === ROLES.OFFICE_OPERATOR;
  const canViewExpenses = isAdmin || role === ROLES.OFFICE_OPERATOR;

  const totals = useQuery(api.bills.totalsByPeriod, { year, month });
  const overviewSummary = useQuery(api.overview.summary, {});
  const settings = useQuery(api.settings.get, {});
  const events = useQuery(api.events.recent, { limit: 12 });
  const analytics = useQuery(api.bills.analytics, {});
  const expensesByCategory = useQuery(api.bills.expensesByCategory, {});
  const ageing = useQuery(api.bills.overdueAgeingSummary, {});
  const seedDemo = useAction(api.demo.createDummyData);
  const currency = settings?.currency ?? "USD";
  const billedPeriod = totals?.available
    ? totals.totals.map((row) => fmtMoney(row.total, row.currency)).join(" · ") || fmtMoney(0, currency)
    : totals?.available === false ? tr("Unavailable") : "…";
  const paidPeriod = totals?.available
    ? totals.totals.map((row) => fmtMoney(row.paid, row.currency)).join(" · ") || fmtMoney(0, currency)
    : totals?.available === false ? tr("Unavailable") : "…";
  const paidRates = totals?.available
    ? totals.totals
        .filter((row) => row.total > 0)
        .map((row) => `${Math.round((row.paid / row.total) * 100)}% ${row.currency}`)
        .join(" · ")
    : undefined;
  const analyticsUnavailableMessage = analytics && !analytics.available
    ? analytics.reason === "mixed_currencies"
      ? tr("Financial chart unavailable for mixed currencies.")
      : analytics.reason === "history_limit"
        ? tr("Financial chart unavailable because the source history exceeds the safe limit.")
        : tr("Financial chart unavailable because the source contains invalid financial data.")
    : tr("Unavailable");

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isCustomer ? tr("My account") : tr("Overview")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isCustomer
              ? tr("Your bills, payments, and services at a glance.")
              : `${periodLabel(year, month)} · ${tr("live utility metrics")}`}
          </p>
        </div>
        {settings && (
          <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1">
            <span
              className={`size-2 rounded-full ${
                settings.stationStatus === "operational"
                  ? "bg-emerald-500"
                  : settings.stationStatus === "maintenance"
                    ? "bg-amber-500"
                    : "bg-red-500"
              }`}
            />
            {tr("Station")} {tr(settings.stationStatus)}
          </Badge>
        )}
      </div>

      {isCustomer && <CustomerOverview />}

      {!isCustomer && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              icon={ReceiptText}
              label={tr("Billed ({period})", { period: label })}
              value={billedPeriod}
              sub={totals?.available ? `${totals.totals.reduce((sum, row) => sum + row.count, 0)} ${tr("bills")}` : undefined}
            />
            <MetricCard
              icon={HandCoins}
              label={tr("Collected (paid)")}
              value={paidPeriod}
              sub={paidRates ? `${paidRates} ${tr("of billed")}` : undefined}
            />
            <MetricCard
              icon={Users}
              label={tr("Active clients")}
              value={overviewSummary === undefined ? "…" : overviewSummary.available ? String(overviewSummary.activeClients) : tr("Unavailable")}
              sub={overviewSummary?.available === false ? tr("Summary unavailable beyond the safe record limit.") : undefined}
            />
            <MetricCard
              icon={Boxes}
              label={tr("Cabinets")}
              value={overviewSummary === undefined ? "…" : overviewSummary.available ? String(overviewSummary.cabinetCount) : tr("Unavailable")}
              sub={
                overviewSummary?.available === false
                  ? tr("Summary unavailable beyond the safe record limit.")
                  : overviewSummary?.available
                  ? `${overviewSummary.attentionCabinets} ${tr("need attention")}`
                  : undefined
              }
            />
          </div>

          {/* ── Charts row 1: revenue trend + payment methods ── */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="card-layered rounded-2xl lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <TrendingUp className="size-4 text-primary" />
                    {tr("Billed vs collected — last 6 months")}
                  </span>
                  {analytics?.available && (
                    <Badge variant="outline" className="gap-1 rounded-full font-normal">
                      {analytics.trend.reduce((s, t) => s + t.billCount, 0)} {tr("bills")}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {analytics === undefined ? (
                  <ChartSkeleton />
                ) : !analytics || !analytics.available ? (
                  <div className="flex h-[260px] items-center justify-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
                    {analyticsUnavailableMessage}
                  </div>
                ) : (
                  <ChartContainer
                    config={{
                      billed: { label: tr("Billed"), color: "var(--chart-1)" },
                      collected: { label: tr("Collected"), color: "var(--chart-5)" },
                      outstanding: { label: tr("Outstanding"), color: "var(--chart-3)" },
                    }}
                    className="aspect-auto h-[260px] w-full"
                  >
                    <AreaChart data={analytics.trend} margin={{ left: 4, right: 8, top: 8 }}>
                      <defs>
                        <linearGradient id="fillBilled" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="fillCollected" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--chart-5)" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="var(--chart-5)" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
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
                        width={52}
                        fontSize={11}
                        tickFormatter={(v: number) => fmtShortMoney(v)}
                      />
                      <Tooltip
                        cursor={{ stroke: "var(--border)" }}
                        content={<MoneyTooltip currency={currency} />}
                      />
                      <Area
                        dataKey="billed"
                        name={tr("Billed")}
                        type="monotone"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#fillBilled)"
                      />
                      <Area
                        dataKey="collected"
                        name={tr("Collected")}
                        type="monotone"
                        stroke="var(--chart-5)"
                        strokeWidth={2}
                        fill="url(#fillCollected)"
                      />
                    </AreaChart>
                  </ChartContainer>
                )}
                {analytics?.available && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <ChartDot color="var(--chart-1)" label={`${tr("Billed")} ${fmtMoney(analytics.trend.reduce((s, t) => s + t.billed, 0), currency)}`} />
                    <ChartDot color="var(--chart-5)" label={`${tr("Collected")} ${fmtMoney(analytics.trend.reduce((s, t) => s + t.collected, 0), currency)}`} />
                    <ChartDot color="var(--chart-3)" label={`${tr("Outstanding")} ${fmtMoney(Math.max(0, analytics.trend.reduce((s, t) => s + t.billed, 0) - analytics.trend.reduce((s, t) => s + t.collected, 0)), currency)}`} />
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="card-layered rounded-2xl">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <PieIcon className="size-4 text-primary" />
                  {tr("Payments this month")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {analytics === undefined ? (
                  <ChartSkeleton />
                ) : !analytics || !analytics.available ? (
                  <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-border px-4 text-center text-sm text-muted-foreground">
                    {analyticsUnavailableMessage}
                  </div>
                ) : analytics.methodTotals.cash + analytics.methodTotals.transfer === 0 ? (
                  <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-border text-center text-sm text-muted-foreground">
                    {tr("No approved payments yet this month.")}
                  </div>
                ) : (
                  <>
                    <ChartContainer
                      config={{
                        cash: { label: tr("Cash"), color: "var(--chart-1)" },
                        transfer: { label: tr("Transfer"), color: "var(--chart-2)" },
                      }}
                      className="aspect-auto h-[160px] w-full"
                    >
                      <PieChart>
                        <Tooltip content={<MoneyTooltip currency={currency} />} />
                        <Pie
                          data={[
                            { name: tr("cash"), value: analytics.methodTotals.cash },
                            { name: tr("transfer"), value: analytics.methodTotals.transfer },
                          ]}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={42}
                          outerRadius={70}
                          paddingAngle={3}
                          strokeWidth={0}
                        >
                          <Cell fill="var(--chart-1)" />
                          <Cell fill="var(--chart-2)" />
                        </Pie>
                      </PieChart>
                    </ChartContainer>
                    <div className="mt-2 space-y-1.5">
                      <ChartDot
                        color="var(--chart-1)"
                        label={`${tr("Cash")} · ${fmtMoney(analytics.methodTotals.cash, currency)}`}
                      />
                      <ChartDot
                        color="var(--chart-2)"
                        label={`${tr("Transfer")} · ${fmtMoney(analytics.methodTotals.transfer, currency)}`}
                      />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ── Charts row 2: collection health + expenses ── */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="card-layered rounded-2xl">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="size-4 text-primary" />
                  {tr("Collection health ({period})", { period: label })}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {!analytics || !analytics.available || analytics.outcome.total === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {analytics === undefined
                      ? tr("Loading…")
                      : analytics?.available
                        ? tr("No bills for this period yet.")
                        : analyticsUnavailableMessage}
                  </p>
                ) : (
                  <>
                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="bg-emerald-500 transition-all"
                        style={{ width: `${(analytics.outcome.paid / analytics.outcome.total) * 100}%` }}
                      />
                      <div
                        className="bg-sky-500 transition-all"
                        style={{ width: `${(analytics.outcome.partial / analytics.outcome.total) * 100}%` }}
                      />
                      <div
                        className="bg-amber-500 transition-all"
                        style={{ width: `${(analytics.outcome.open / analytics.outcome.total) * 100}%` }}
                      />
                    </div>
                    <div className="space-y-2 text-sm">
                      <OutcomeRow icon={CheckCircle2} tone="text-emerald-600" label={tr("Fully paid")} value={analytics.outcome.paid} total={analytics.outcome.total} />
                      <OutcomeRow icon={CircleDot} tone="text-sky-600" label={tr("Partially paid")} value={analytics.outcome.partial} total={analytics.outcome.total} />
                      <OutcomeRow icon={CircleDashed} tone="text-amber-600" label={tr("Still open")} value={analytics.outcome.open} total={analytics.outcome.total} />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card className="card-layered rounded-2xl" data-testid="overview-overdue-ageing">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Clock className="size-4 text-primary" />
                    {tr("Overdue ageing")}
                  </span>
                  {ageing && ageing.count > 0 && (
                    <Badge variant="outline" className="gap-1 rounded-full font-normal">
                      {ageing.count} {tr("bills")}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {!ageing ? (
                  <p className="text-sm text-muted-foreground">{tr("Loading…")}</p>
                ) : ageing.available === false ? (
                  <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-dashed border-amber-300 px-4 text-center text-sm text-amber-800 dark:border-amber-900 dark:text-amber-200">
                    {tr("Overdue totals unavailable because this workspace exceeds the safe history-read limit.")}
                  </div>
                ) : ageing.count === 0 ? (
                  <div className="flex h-[140px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                    {tr("No overdue bills — collections are on track.")}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {ageing.currencies.map((currencyAgeing) => (
                      <section key={currencyAgeing.currency} aria-label={currencyAgeing.currency}>
                        <div className="mb-2 flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium">{currencyAgeing.currency}</span>
                          <span className="text-xs text-muted-foreground">
                            {currencyAgeing.count} {tr("bills")} · {fmtMoney(currencyAgeing.amount, currencyAgeing.currency)}
                          </span>
                        </div>
                        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                          {currencyAgeing.buckets.map((entry) => (
                            <div
                              key={entry.bucket}
                              className={OVERDUE_AGE_BAR[entry.bucket]}
                              style={{
                                width: `${Math.max(4, (entry.amount / Math.max(1, currencyAgeing.amount)) * 100)}%`,
                              }}
                              title={`${tr(OVERDUE_AGE_LABEL[entry.bucket])} · ${fmtMoney(entry.amount, currencyAgeing.currency)}`}
                            />
                          ))}
                        </div>
                        <div className="mt-2 space-y-2 text-sm">
                          {currencyAgeing.buckets.map((entry) => (
                            <div
                              key={entry.bucket}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className={`size-2.5 rounded-full ${OVERDUE_AGE_BAR[entry.bucket]}`}
                                />
                                {tr(OVERDUE_AGE_LABEL[entry.bucket])}
                              </span>
                              <span className="tabular-nums text-muted-foreground">
                                {entry.count} {tr("bills")} ·{" "}
                                <span className="font-medium text-foreground">
                                  {fmtMoney(entry.amount, currencyAgeing.currency)}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="card-layered rounded-2xl lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Wallet className="size-4 text-primary" />
                    {tr("Expenses by category")}
                  </span>
                  <Button asChild variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground">
                    <Link to="/app/expenses">{tr("View all")}</Link>
                  </Button>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {expensesByCategory === undefined ? (
                  <ChartSkeleton />
                ) : !expensesByCategory.available ? (
                  <div className="flex h-[180px] items-center justify-center rounded-xl border border-dashed border-amber-300 px-4 text-center text-sm text-amber-800 dark:border-amber-900 dark:text-amber-200">
                    {expensesByCategory.reason === "history_limit"
                      ? tr("Expense chart unavailable because expense history exceeds the safe limit.")
                      : tr("Expense chart unavailable because source data is inconsistent.")}
                  </div>
                ) : expensesByCategory.categories.length === 0 ? (
                  <div className="flex h-[180px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
                    {tr("No expenses recorded yet.")}
                  </div>
                ) : (
                  <ChartContainer
                    config={{ amount: { label: tr("Amount") } }}
                    className="aspect-auto h-[200px] w-full"
                  >
                    <BarChart
                      layout="vertical"
                      data={expensesByCategory.categories}
                      margin={{ left: 8, right: 16, top: 4 }}
                    >
                      <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                      <XAxis
                        type="number"
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                        tickFormatter={(v: number) => fmtShortMoney(v)}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        tickLine={false}
                        axisLine={false}
                        width={110}
                        fontSize={12}
                      />
                      <Tooltip
                        cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                        content={<MoneyTooltip currency={currency} />}
                      />
                      <Bar dataKey="amount" radius={[0, 6, 6, 0]} barSize={18}>
                        {expensesByCategory.categories.map((_, i) => (
                          <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="card-layered rounded-2xl lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="size-4 text-primary" />
                  {tr("Activity feed (realtime)")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!events && (
                  <p className="text-sm text-muted-foreground">{tr("Loading…")}</p>
                )}
                {events && events.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border p-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      {tr("No activity yet. Load demo data to explore the full flow: users, clients, cables & switches, bills, collections.")}
                    </p>
                    {(role === ROLES.TENANT_ADMIN || role === ROLES.OFFICE_OPERATOR) && (
                      <Button
                        size="sm"
                        className="mt-4"
                        disabled={seeding}
                        onClick={async () => {
                          setSeeding(true);
                          try {
                            const res = await seedDemo({});
                            const creds = (res.users as string[]).filter((u) => u.includes("/"));
                            if (creds.length > 0) {
                              toast.info(
                                tr("Demo users created: {creds}", { creds: creds.join(" · ") }),
                                { duration: 15000 },
                              );
                            }
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : tr("Seeding failed"),
                            );
                          } finally {
                            setSeeding(false);
                          }
                        }}
                      >
                        {seeding ? tr("Seeding…") : tr("Load demo data")}
                      </Button>
                    )}
                  </div>
                )}
                <div className="space-y-3">
                  {(events ?? []).map((e) => (
                    <div key={e._id} className="flex items-start gap-3 text-sm">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                      <div className="min-w-0">
                        <p className="font-medium leading-tight">{e.type}</p>
                        {e.summary && (
                          <p className="truncate text-xs text-muted-foreground">
                            {e.summary}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card className="card-layered rounded-2xl">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">{tr("Quick actions")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {canManageClients && (
                    <Button asChild variant="secondary" className="w-full justify-start">
                      <Link to="/app/clients">
                        <Users className="size-4" /> {tr("Manage clients")}
                      </Link>
                    </Button>
                  )}
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/network">
                      <Cable className="size-4" /> {tr("Cables & switches")}
                    </Link>
                  </Button>
                  {isAdmin && (
                    <Button asChild variant="secondary" className="w-full justify-start">
                      <Link to="/app/bills">
                        <ReceiptText className="size-4" /> {tr("Generate bills")}
                      </Link>
                    </Button>
                  )}
                  {isAdmin && (
                    <Button asChild variant="secondary" className="w-full justify-start">
                      <Link to="/app/collections">
                        <HandCoins className="size-4" /> {tr("Approve collections")}
                      </Link>
                    </Button>
                  )}
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <Link to="/app/tasks">
                      <KanbanSquare className="size-4" /> {tr("Team tasks")}
                    </Link>
                  </Button>
                  {canViewExpenses && (
                    <Button asChild variant="secondary" className="w-full justify-start">
                      <Link to="/app/expenses">
                        <Wallet className="size-4" /> {tr("Expenses")}
                      </Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Small presentational helpers ──────────────────────────────────────────────

function ChartDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

function OutcomeRow({
  icon: Icon,
  tone,
  label,
  value,
  total,
}: {
  icon: typeof CheckCircle2;
  tone: string;
  label: string;
  value: number;
  total: number;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-muted-foreground">
        <Icon className={`size-4 ${tone}`} />
        {label}
      </span>
      <span className="font-medium tabular-nums">
        {value}
        <span className="ml-1 text-xs text-muted-foreground">
          ({Math.round((value / total) * 100)}%)
        </span>
      </span>
    </div>
  );
}

function ChartSkeleton() {
  const { t } = useLanguage();
  return (
    <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-border">
      <p className="text-sm text-muted-foreground">{t("Loading charts…")}</p>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card className="card-layered rounded-2xl">
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <Icon className="size-4 text-muted-foreground" />
        </div>
        <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
        {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}

// ── Customer view ─────────────────────────────────────────────────────────────

function CustomerOverview() {
  const { t: tr } = useLanguage();
  const clients = useQuery(api.clients.list, {});
  const client = clients?.[0];
  const canonicalBalance = useQuery(
    api.clients.balance,
    client ? { clientId: client._id } : "skip",
  );
  const settings = useQuery(api.settings.get, {});
  const currency = settings?.currency ?? "USD";

  const myCables = useQuery(
    api.network.listTvCables,
    client ? { clientId: client._id } : "skip",
  );
  const mySwitches = useQuery(
    api.network.listSwitches,
    client ? { clientId: client._id } : "skip",
  );
  const myReadings = useQuery(
    api.readings.listByClient,
    client ? { clientId: client._id } : "skip",
  );

  if (!clients) return <p className="text-sm text-muted-foreground">{tr("Loading…")}</p>;
  if (!client) {
    return (
      <Card className="card-layered rounded-2xl">
        <CardContent className="p-8 text-center text-sm text-muted-foreground">
          {tr("Your account is not linked to a client record yet. Please contact your operator.")}
        </CardContent>
      </Card>
    );
  }

  // Aggregate kWh per period, ascending, last 6 periods.
  const byPeriod = new Map<string, { label: string; kwh: number }>();
  for (const r of myReadings ?? []) {
    const key = `${r.year}-${String(r.month).padStart(2, "0")}`;
    const label = `${r.month}/${String(r.year).slice(2)}`;
    const prev = byPeriod.get(key) ?? { label, kwh: 0 };
    byPeriod.set(key, { label, kwh: prev.kwh + r.kwh });
  }
  const consumption = [...byPeriod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-6)
    .map(([, v]) => v);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          icon={ReceiptText}
          label={tr("Balance due")}
          value={canonicalBalance === undefined
            ? tr("Loading…")
            : canonicalBalance === null
              ? "—"
              : canonicalBalance.status === "available"
                ? formatAmountsByCurrency(canonicalBalance.byCurrency, currency)
                : tr("Balance unavailable")}
        />
        <MetricCard icon={Cable} label={tr("TV cables")} value={String(myCables?.length ?? 0)} />
        <MetricCard icon={Zap} label={tr("Switches")} value={String(mySwitches?.length ?? 0)} />
      </div>

      <Card className="card-layered rounded-2xl">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="size-4 text-primary" />
            {tr("Your electricity consumption (kWh)")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {consumption.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground">
              {tr("No meter readings for your account yet.")}
            </div>
          ) : (
            <ChartContainer
              config={{ kwh: { label: tr("kWh"), color: "var(--chart-2)" } }}
              className="aspect-auto h-[200px] w-full"
            >
              <BarChart data={consumption} margin={{ left: 0, right: 8, top: 8 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} width={40} fontSize={11} />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                  content={({ active, payload, label }: { active?: boolean; payload?: TooltipPayloadItem[]; label?: string | number }) =>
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
                <Bar dataKey="kwh" fill="var(--chart-2)" radius={[6, 6, 0, 0]} barSize={36} />
              </BarChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
