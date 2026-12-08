import { useQuery, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { usePeriod } from "@/hooks/use-period";
import { fmtMoney, periodLabel } from "@/lib/format";
import { ROLES } from "@/convex/schema";
import { canLoadDemoData } from "@/lib/demo-access";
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
  Line,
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
  Activity,
  TrendingUp,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  BarChart3,
  Clock,
} from "lucide-react";
import { Link } from "react-router";
import { useState } from "react";
import { useLanguage } from "@/lib/i18n";
import { OVERDUE_AGE_BAR, OVERDUE_AGE_LABEL } from "@/lib/bill-status";
import {
  CHART_COLORS,
  fmtShortMoney,
  formatCount,
} from "./overview/format";
import { MoneyTooltip } from "./overview/MoneyTooltip";
import {
  ChartDot,
  ChartSkeleton,
  MetricCard,
  OutcomeRow,
  PaymentMethodBreakdown,
} from "./overview/parts";
import CustomerOverview from "./overview/CustomerOverview";
import PowerFlow from "./overview/PowerFlow";

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Overview() {
  const { user } = useAuth();
  const { t: tr } = useLanguage();
  const role = user?.role;
  const { year, month, label } = usePeriod();
  const [seeding, setSeeding] = useState(false);
  const isCustomer = role === ROLES.CUSTOMER;
  const isAdmin = role === ROLES.TENANT_ADMIN || role === ROLES.PLATFORM_ADMIN;
  const canSeedDemoData = canLoadDemoData(role);
  // Role-scoped quick actions — only surface shortcuts the role can actually use
  const canManageClients = isAdmin || role === ROLES.OFFICE_OPERATOR;
  const canViewExpenses = isAdmin || role === ROLES.OFFICE_OPERATOR;

  const totals = useQuery(api.bills.totalsByPeriod, { year, month });
  const overviewSummary = useQuery(api.overview.summary, {});
  const settings = useQuery(api.settings.get, {});
  const events = useQuery(api.events.recent, isAdmin ? { limit: 12 } : "skip");
  const analytics = useQuery(api.bills.analytics, {});
  const expensesByCategory = useQuery(
    api.bills.expensesByCategory,
    canViewExpenses ? {} : "skip",
  );
  const ageing = useQuery(api.bills.overdueAgeingSummary, {});
  const seedDemo = useAction(api.demo.createDummyData);
  const currency = settings?.currency ?? "USD";
  const summaryAvailable = overviewSummary?.available === true;
  const billedPeriod = totals?.available
    ? totals.totals
        .map((row) => fmtMoney(row.total, row.currency))
        .join(" · ") || fmtMoney(0, currency)
    : totals?.available === false
      ? tr("Unavailable")
      : "…";
  const paidPeriod = totals?.available
    ? totals.totals
        .map((row) => fmtMoney(row.paid, row.currency))
        .join(" · ") || fmtMoney(0, currency)
    : totals?.available === false
      ? tr("Unavailable")
      : "…";
  const paidRates = totals?.available
    ? totals.totals
        .filter((row) => row.total > 0)
        .map(
          (row) =>
            `${Math.round((row.paid / row.total) * 100)}% ${row.currency}`,
        )
        .join(" · ")
    : undefined;
  const analyticsUnavailableMessage =
    analytics && !analytics.available
      ? analytics.reason === "mixed_currencies"
        ? tr("Financial chart unavailable for mixed currencies.")
        : analytics.reason === "history_limit"
          ? tr(
              "Bill and payment aggregate backfills are required for exact charts at this scale.",
            )
          : tr(
              "Financial chart unavailable because the source contains invalid financial data.",
            )
      : tr("Unavailable");
  const summaryRollupPending = overviewSummary?.available === false;
  const financialRollupPending =
    analytics?.available === false && analytics.reason === "history_limit";

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 sm:space-y-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight lg:text-[30px] lg:leading-9">
            {isCustomer ? tr("My account") : tr("Overview")}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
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
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              icon={ReceiptText}
              label={tr("Billed ({period})", { period: label })}
              value={billedPeriod}
              sub={
                totals?.available
                  ? `${formatCount(totals.totals.reduce((sum, row) => sum + row.count, 0))} ${tr("bills")}`
                  : undefined
              }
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
              value={
                overviewSummary === undefined
                  ? "…"
                  : summaryAvailable
                    ? formatCount(overviewSummary.activeClients)
                    : tr("Unavailable")
              }
            />
            <MetricCard
              icon={Boxes}
              label={tr("Cabinets")}
              value={
                overviewSummary === undefined
                  ? "…"
                  : summaryAvailable
                    ? formatCount(overviewSummary.cabinetCount)
                    : tr("Unavailable")
              }
              sub={
                summaryAvailable
                  ? `${formatCount(overviewSummary.attentionCabinets)} ${tr("need attention")}`
                  : undefined
              }
            />
          </div>

          {(summaryRollupPending || financialRollupPending) && (
            <div
              role="status"
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
              data-testid="overview-rollup-notice"
            >
              {tr(
                "Exact workspace counts and financial charts remain unavailable until their historical aggregate backfills finish. If this message remains after reloading once the backfills report complete, ask your deployment administrator to verify this app and its Convex functions use the same deployment.",
              )}
            </div>
          )}

          {(isAdmin || role === ROLES.OFFICE_OPERATOR || role === ROLES.FIELD_OPERATOR) && <PowerFlow />}

          {/* ── Charts row 1: revenue trend + payment methods ── */}
          <div className="grid min-w-0 gap-4 xl:grid-cols-3">
            <Card className="card-layered min-w-0 rounded-2xl xl:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <TrendingUp className="size-4 text-primary" />
                    {tr("Billed vs collected — last 6 months")}
                  </span>
                  {analytics?.available && (
                    <Badge
                      variant="outline"
                      className="gap-1 rounded-full font-normal"
                    >
                      {analytics.trend.reduce((s, t) => s + t.billCount, 0)}{" "}
                      {tr("bills")}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {analytics === undefined ? (
                  <ChartSkeleton />
                ) : !analytics || !analytics.available ? (
                  <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
                    {analyticsUnavailableMessage}
                  </div>
                ) : (
                  <ChartContainer
                    config={{
                      billed: { label: tr("Billed"), color: "var(--chart-1)" },
                      collected: {
                        label: tr("Collected"),
                        color: "var(--chart-5)",
                      },
                      outstanding: {
                        label: tr("Outstanding"),
                        color: "var(--chart-3)",
                      },
                    }}
                    className="aspect-auto h-[260px] w-full"
                  >
                    <AreaChart
                      data={analytics.trend}
                      margin={{ left: 4, right: 8, top: 8 }}
                    >
                      <defs>
                        <linearGradient
                          id="fillBilled"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="5%"
                            stopColor="var(--chart-1)"
                            stopOpacity={0.28}
                          />
                          <stop
                            offset="95%"
                            stopColor="var(--chart-1)"
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        vertical={false}
                        strokeDasharray="3 3"
                        stroke="var(--border)"
                        opacity={0.65}
                      />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={8}
                        fontSize={12}
                      />
                      <YAxis
                        yAxisId="billed"
                        tickLine={false}
                        axisLine={false}
                        width={52}
                        fontSize={11}
                        tickFormatter={(v: number) => fmtShortMoney(v)}
                        tickCount={4}
                      />
                      <YAxis
                        yAxisId="collected"
                        orientation="right"
                        tickLine={false}
                        axisLine={false}
                        width={48}
                        fontSize={11}
                        tick={{ fill: "var(--chart-5)" }}
                        tickFormatter={(v: number) => fmtShortMoney(v)}
                        tickCount={4}
                      />
                      <Tooltip
                        cursor={{ stroke: "var(--border)" }}
                        content={<MoneyTooltip currency={currency} />}
                      />
                      <Area
                        dataKey="billed"
                        name={tr("Billed")}
                        yAxisId="billed"
                        type="monotone"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#fillBilled)"
                      />
                      <Line
                        dataKey="collected"
                        name={tr("Collected")}
                        yAxisId="collected"
                        type="monotone"
                        stroke="var(--chart-5)"
                        strokeWidth={2.5}
                        dot={{ r: 2.5, fill: "var(--chart-5)" }}
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  </ChartContainer>
                )}
                {analytics?.available && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <ChartDot
                      color="var(--chart-1)"
                      label={`${tr("Billed")} ${fmtMoney(
                        analytics.trend.reduce((s, t) => s + t.billed, 0),
                        currency,
                      )}`}
                    />
                    <ChartDot
                      color="var(--chart-5)"
                      label={`${tr("Collected")} · ${tr("right axis")} ${fmtMoney(
                        analytics.trend.reduce((s, t) => s + t.collected, 0),
                        currency,
                      )}`}
                    />
                    <ChartDot
                      color="var(--chart-3)"
                      label={`${tr("Outstanding")} ${fmtMoney(Math.max(0, analytics.trend.reduce((s, t) => s + t.billed, 0) - analytics.trend.reduce((s, t) => s + t.collected, 0)), currency)}`}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
            <Card className="card-flat min-w-0 rounded-xl">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <HandCoins className="size-4 text-primary" />
                  {tr("Payments this month")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {analytics === undefined ? (
                  <ChartSkeleton />
                ) : !analytics || !analytics.available ? (
                  <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
                    {analyticsUnavailableMessage}
                  </div>
                ) : analytics.methodTotals.cash +
                    analytics.methodTotals.transfer ===
                  0 ? (
                    <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
                    {tr("No approved payments yet this month.")}
                  </div>
                ) : (
                  <PaymentMethodBreakdown
                    totals={analytics.methodTotals}
                    currency={currency}
                    labels={{ cash: tr("Cash"), transfer: tr("Transfer") }}
                  />
                )}
              </CardContent>
            </Card>
          </div>

          {/* ── Charts row 2: collection health + expenses ── */}
          <div
            className={`grid min-w-0 gap-4 sm:grid-cols-2 ${canViewExpenses ? "xl:grid-cols-12" : "xl:grid-cols-6"}`}
          >
            <Card className="card-flat min-w-0 rounded-xl xl:col-span-3">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="size-4 text-primary" />
                  {tr("Collection health ({period})", { period: label })}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {!analytics ||
                !analytics.available ||
                analytics.outcome.total === 0 ? (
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
                        style={{
                          width: `${(analytics.outcome.paid / analytics.outcome.total) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-sky-500 transition-all"
                        style={{
                          width: `${(analytics.outcome.partial / analytics.outcome.total) * 100}%`,
                        }}
                      />
                      <div
                        className="bg-amber-500 transition-all"
                        style={{
                          width: `${(analytics.outcome.open / analytics.outcome.total) * 100}%`,
                        }}
                      />
                    </div>
                    <div className="space-y-2 text-sm">
                      <OutcomeRow
                        icon={CheckCircle2}
                        tone="text-emerald-600"
                        label={tr("Fully paid")}
                        value={analytics.outcome.paid}
                        total={analytics.outcome.total}
                      />
                      <OutcomeRow
                        icon={CircleDot}
                        tone="text-sky-600"
                        label={tr("Partially paid")}
                        value={analytics.outcome.partial}
                        total={analytics.outcome.total}
                      />
                      <OutcomeRow
                        icon={CircleDashed}
                        tone="text-amber-600"
                        label={tr("Still open")}
                        value={analytics.outcome.open}
                        total={analytics.outcome.total}
                      />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card
              className="card-flat min-w-0 rounded-xl xl:col-span-3"
              data-testid="overview-overdue-ageing"
            >
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center justify-between text-base">
                  <span className="flex items-center gap-2">
                    <Clock className="size-4 text-primary" />
                    {tr("Overdue ageing")}
                  </span>
                  {ageing && ageing.count > 0 && (
                    <Badge
                      variant="outline"
                      className="gap-1 rounded-full font-normal"
                    >
                      {ageing.count} {tr("bills")}
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {!ageing ? (
                  <p className="text-sm text-muted-foreground">
                    {tr("Loading…")}
                  </p>
                ) : ageing.available === false ? (
                    <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-amber-300 px-4 py-3 text-center text-sm text-amber-800 dark:border-amber-900 dark:text-amber-200">
                    {tr(
                      "Complete the overdue summary rollup to show exact totals for the full workspace.",
                    )}
                  </div>
                ) : ageing.count === 0 ? (
                    <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
                    {tr("No overdue bills — collections are on track.")}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {ageing.currencies.map((currencyAgeing) => (
                      <section
                        key={currencyAgeing.currency}
                        aria-label={currencyAgeing.currency}
                      >
                        <div className="mb-2 flex items-baseline justify-between gap-2 text-sm">
                          <span className="font-medium">
                            {currencyAgeing.currency}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {currencyAgeing.count} {tr("bills")} ·{" "}
                            {fmtMoney(
                              currencyAgeing.amount,
                              currencyAgeing.currency,
                            )}
                          </span>
                        </div>
                        <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                          {currencyAgeing.buckets
                            .filter((entry) => entry.amount > 0)
                            .map((entry) => (
                              <div
                                key={entry.bucket}
                                className={OVERDUE_AGE_BAR[entry.bucket]}
                                style={{
                                  width: `${(entry.amount / Math.max(1, currencyAgeing.amount)) * 100}%`,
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
                                  {fmtMoney(
                                    entry.amount,
                                    currencyAgeing.currency,
                                  )}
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

            {canViewExpenses && (
              <Card className="card-flat min-w-0 rounded-xl xl:col-span-6">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span className="flex items-center gap-2">
                      <Wallet className="size-4 text-primary" />
                      {tr("Expenses by category (USD)")}
                    </span>
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-muted-foreground"
                    >
                      <Link to="/app/expenses">{tr("View all")}</Link>
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {expensesByCategory === undefined ? (
                    <ChartSkeleton />
                  ) : !expensesByCategory.available ? (
                    <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-amber-300 px-4 py-3 text-center text-sm text-amber-800 dark:border-amber-900 dark:text-amber-200">
                      {expensesByCategory.reason === "history_limit"
                        ? tr(
                            "Expense aggregate backfill is required for this chart at larger scale.",
                          )
                        : expensesByCategory.reason === "category_limit"
                          ? tr(
                              "Expense chart unavailable because category count exceeds the safe limit.",
                            )
                          : tr(
                              "Expense chart unavailable because source data is inconsistent.",
                            )}
                    </div>
                  ) : expensesByCategory.categories.length === 0 ? (
                    <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
                      {tr("No USD expenses recorded yet.")}
                    </div>
                  ) : (
                    <ChartContainer
                      config={{ amount: { label: tr("Amount") } }}
                      className="aspect-auto h-[184px] w-full"
                    >
                      <BarChart
                        layout="vertical"
                        data={expensesByCategory.categories}
                        margin={{ left: 8, right: 16, top: 4 }}
                      >
                        <CartesianGrid
                          horizontal={false}
                          strokeDasharray="3 3"
                        />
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
                          content={<MoneyTooltip currency="USD" />}
                        />
                        <Bar
                          dataKey="amount"
                          radius={[0, 6, 6, 0]}
                          barSize={18}
                        >
                          {expensesByCategory.categories.map((_, i) => (
                            <Cell
                              key={i}
                              fill={CHART_COLORS[i % CHART_COLORS.length]}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ChartContainer>
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          <div className={`grid gap-4 ${isAdmin ? "lg:grid-cols-3" : "grid-cols-1"}`}>
            {isAdmin && (
              <Card className="card-flat min-w-0 rounded-xl lg:col-span-2">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Activity className="size-4 text-primary" />
                  {tr("Activity feed (realtime)")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {!events && (
                  <p className="text-sm text-muted-foreground">
                    {tr("Loading…")}
                  </p>
                )}
                {events && events.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border p-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      {tr(
                        "No activity yet. Load demo data to explore the full flow: users, clients, cables & switches, bills, collections.",
                      )}
                    </p>
                    {canSeedDemoData && (
                      <Button
                        size="sm"
                        className="mt-4"
                        disabled={seeding}
                        onClick={async () => {
                          setSeeding(true);
                          try {
                            const res = await seedDemo({});
                            if (res.skipped) {
                              toast.info(
                                tr("Demo data already exists; no records were added."),
                              );
                              return;
                            }
                            const creds = res.users.filter((u) =>
                              u.includes("/"),
                            );
                            if (creds.length > 0) {
                              toast.info(
                                tr("Demo users created: {creds}", {
                                  creds: creds.join(" · "),
                                }),
                                { duration: 15000 },
                              );
                            }
                          } catch (err) {
                            toast.error(
                              err instanceof Error
                                ? err.message
                                : tr("Seeding failed"),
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
            )}

            <div className="space-y-4">
              <Card className="card-flat rounded-xl">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">
                    {tr("Quick actions")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {canManageClients && (
                    <Button
                      asChild
                      variant="secondary"
                      className="w-full justify-start"
                    >
                      <Link to="/app/clients">
                        <Users className="size-4" /> {tr("Manage clients")}
                      </Link>
                    </Button>
                  )}
                  <Button
                    asChild
                    variant="secondary"
                    className="w-full justify-start"
                  >
                    <Link to="/app/network">
                      <Cable className="size-4" /> {tr("Cables & switches")}
                    </Link>
                  </Button>
                  {isAdmin && (
                    <Button
                      asChild
                      variant="secondary"
                      className="w-full justify-start"
                    >
                      <Link to="/app/bills">
                        <ReceiptText className="size-4" />{" "}
                        {tr("Generate bills")}
                      </Link>
                    </Button>
                  )}
                  {isAdmin && (
                    <Button
                      asChild
                      variant="secondary"
                      className="w-full justify-start"
                    >
                      <Link to="/app/collections">
                        <HandCoins className="size-4" />{" "}
                        {tr("Approve collections")}
                      </Link>
                    </Button>
                  )}
                  <Button
                    asChild
                    variant="secondary"
                    className="w-full justify-start"
                  >
                    <Link to="/app/tasks">
                      <KanbanSquare className="size-4" /> {tr("Team tasks")}
                    </Link>
                  </Button>
                  {canViewExpenses && (
                    <Button
                      asChild
                      variant="secondary"
                      className="w-full justify-start"
                    >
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
