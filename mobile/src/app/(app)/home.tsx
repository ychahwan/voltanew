import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "convex/react";
import { BarChart } from "react-native-gifted-charts";
import { LinearGradient } from "expo-linear-gradient";
import { Card, Empty, Icon, Loading, Screen, SectionTitle, Stat, statusTone, Chip } from "@/components/ui";
import { QueryBoundary } from "@/components/QueryBoundary";
import { api, ROLES } from "@/lib/api";
import { typeScale, radius } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { formatMoney, formatTotals, timeAgo, totalsByCurrency } from "@/lib/money";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { roleLabel } from "@/lib/roles";
import { router } from "expo-router";

/**
 * Tenant admin home — "command center".
 * Period selector (Today / Week / Month) drives three views:
 *  - Collections per collector (bar chart)
 *  - Open tasks per field operator (list + bars)
 *  - Expenses total (Stat cards, USD + LBP)
 * Charts default to the current day. Everything is read-only.
 */

type Range = "day" | "week" | "month";
const RANGES: { key: Range; label: string }[] = [
  { key: "day", label: "Today" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
];

const DAY = 86_400_000;

export default function Home() {
  // Scoped boundary: a regressed/missing server function must not blank the
  // whole app — only this screen falls back, with a retry.
  return (
    <QueryBoundary>
      <HomeInner />
    </QueryBoundary>
  );
}

function HomeInner() {
  const { user } = useCurrentUser();
  const canViewExpenses = user?.role === ROLES.TENANT_ADMIN ||
    user?.role === ROLES.PLATFORM_ADMIN || user?.role === ROLES.OFFICE_OPERATOR;
  const { t } = useTheme();
  const [range, setRange] = useState<Range>("day");
  // Window start: today = local midnight; week = 7 days back; month = calendar month start.
  const rangeStart = useMemo(() => {
    const now = new Date();
    if (range === "day") {
      return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }
    if (range === "week") return now.getTime() - 7 * DAY;
    return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  }, [range]);

  const settings = useQuery(api.settings.get, {});
  const dashboardActivity = useQuery(api.payments.dashboardActivity, { since: rangeStart });
  const collectionTotals = useQuery(api.payments.totalsByCurrency, {});
  const overviewSummary = useQuery(api.overview.summary, {});
  const taskSummary = useQuery(api.tasks.dashboardSummary, {});
  const uploads = useQuery(api.aiReading.listUploads, {});
  const events = useQuery(api.events.recent, { limit: 8 });
  const expensesSummary = useQuery(
    api.expenses.summary,
    canViewExpenses ? {} : "skip",
  );

  const loading =
    settings === undefined ||
    dashboardActivity === undefined ||
    collectionTotals === undefined ||
    overviewSummary === undefined ||
    taskSummary === undefined ||
    uploads === undefined ||
    events === undefined ||
    (canViewExpenses && expensesSummary === undefined);

  // The server returns exact per-collector/currency activity for the selected
  // date window, or an explicit tooMany state instead of a partial aggregate.
  const collectorChart = useMemo(() => {
    if (loading || dashboardActivity?.tooMany) return [];
    return (dashboardActivity?.byCollectorCurrency ?? []).slice(0, 6).map((entry) => ({
      name: entry.collectorName,
      total: entry.total,
      count: entry.count,
      currency: entry.currency,
    }));
  }, [loading, dashboardActivity]);

  // ── Open tasks per field operator ────────────────────────────────────────
  const openByField = useMemo(() => {
    if (loading || !taskSummary?.available) return [];
    return taskSummary.byAssignee;
  }, [loading, taskSummary]);

  // ── Alerts (period-agnostic) ─────────────────────────────────────────────
  const alerts = useMemo(() => {
    if (loading) return [];
    const out: { icon: string; color: string; text: string; route?: string }[] = [];
    if (dashboardActivity?.hasPending) {
      out.push({
        icon: "cash-outline",
        color: t.info,
        text: "Collections awaiting approval",
        route: "/(app)/approvals",
      });
    }
    const offline = overviewSummary?.available ? overviewSummary.offlineCabinetCount : 0;
    if (offline > 0) {
      out.push({ icon: "warning-outline", color: t.danger, text: `${offline} cabinet${offline > 1 ? "s" : ""} offline` });
    }
    const maint = overviewSummary?.available ? overviewSummary.maintenanceCabinetCount : 0;
    if (maint > 0) {
      out.push({ icon: "build-outline", color: t.warning, text: `${maint} cabinet${maint > 1 ? "s" : ""} in maintenance` });
    }
    const failed = (uploads ?? []).filter((u) => u.status === "failed").length;
    if (failed > 0) {
      out.push({ icon: "image-outline", color: t.danger, text: `${failed} meter upload${failed > 1 ? "s" : ""} failed` });
    }
    const overdue = taskSummary?.available ? taskSummary.overdueCount : 0;
    if (overdue > 0) {
      out.push({ icon: "timer-outline", color: t.warning, text: `${overdue} task${overdue > 1 ? "s" : ""} past due` });
    }
    return out;
  }, [loading, dashboardActivity, overviewSummary, uploads, taskSummary, t]);

  // ── All-time money stats (period-independent) ────────────────────────────
  // Per-currency totals rendered as "$1,234 · £500,000" — never a single
  // mixed sum (matches expenseTotalsByCurrency on the web).
  const approvedTotal =
    collectionTotals?.available === false
      ? "Unavailable"
      : formatTotals(
          (collectionTotals?.totals ?? [])
            .filter((total) => total.approved > 0)
            .map((total) => ({ currency: total.currency, total: total.approved })),
        );
  const pendingTotal =
    collectionTotals?.available === false
      ? "Unavailable"
      : formatTotals(
          (collectionTotals?.totals ?? [])
            .filter((total) => total.pending > 0)
            .map((total) => ({ currency: total.currency, total: total.pending })),
        );
  const station = settings?.stationStatus ?? "operational";

  // Range-scoped money (collected in range, any non-rejected status counted
  // at face value — same rule as the chart below).
  const collectedInRange = dashboardActivity?.tooMany
    ? "Unavailable"
    : formatTotals(totalsByCurrency(
        (dashboardActivity?.byCollectorCurrency ?? []).map((entry) => ({
          amount: entry.total,
          currency: entry.currency,
        })),
      ));

  const expensesFor = (r: Range): number | null => {
    const s = expensesSummary;
    if (!s?.available) return null;
    if (r === "day") return s.day;
    if (r === "week") return s.week;
    return s.month;
  };
  const expenseUsd = expensesFor(range);
  const expenseLbp = expensesSummary?.available
    ? expensesSummary[range === "day" ? "dayLbp" : range === "week" ? "weekLbp" : "monthLbp"]
    : null;

  if (loading) return <Loading label="Loading dashboard…" />;

  // Bar colors: a distinct hue per bar — never one color that can blend into
  // the card. Cycle teal → blue → violet → amber → rose → green.
  const barPalette = [t.auroraA, t.auroraB, t.auroraC, t.warning, t.danger, t.success];

  return (
    <Screen>
      {/* Aurora hero + period selector */}
      <LinearGradient
        colors={[t.auroraC, t.auroraB, t.surface]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[s.hero, { borderColor: t.border }]}
      >
        <View style={s.heroRow}>
          <View style={s.heroOverlay}>
            <Text style={[s.greet, { color: t.text }]}>
              {greeting()}, {firstName(user?.name)}
            </Text>
            <Text style={[s.greetSub, { color: t.heroSub }]}>
              {roleLabel(user?.role)} · live workspace
            </Text>
            <Text style={[s.heroMoney, { color: t.auroraA }]}>
              {collectedInRange}
              <Text style={[s.heroMoneySub, { color: t.heroSub }]}> collected · {rangeLabel(range)}</Text>
            </Text>
          </View>
          <View style={s.heroChip}>
            <Chip
              label={station}
              tone={statusTone(station)}
              icon={station === "operational" ? "checkmark-circle" : "alert-circle"}
            />
          </View>
        </View>
      </LinearGradient>

      {/* Period chips */}
      <View style={s.rangeRow}>
        {RANGES.map((r) => (
          <Pressable
            key={r.key}
            onPress={() => setRange(r.key)}
            style={[
              s.rangeChip,
              { backgroundColor: t.surface, borderColor: t.border },
              range === r.key && { backgroundColor: t.primarySoft, borderColor: t.auroraA },
            ]}
          >
            <Text
              style={[
                s.rangeText,
                { color: t.textMuted },
                range === r.key && { color: t.auroraA },
              ]}
            >
              {r.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Money at a glance (all-time + range expenses) */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stat label="Collected" value={approvedTotal} icon="checkmark-done" tone="success" />
        <Stat label="Pending" value={pendingTotal} icon="hourglass" tone="warning" />
      </View>
      {collectionTotals?.available === false && (
        <Text style={{ color: t.textMuted, fontSize: 12, marginTop: 6 }}>
          All-time collection totals exceed the safe history limit and are unavailable.
        </Text>
      )}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        {canViewExpenses && (
          <Stat
            label={`Expenses · ${rangeLabel(range)} · USD`}
            value={expenseUsd === null ? "Unavailable" : formatMoney(expenseUsd, "USD")}
            icon="cart-outline"
            tone="danger"
          />
        )}
        <Stat label="Open tasks" value={taskSummary?.available ? String(taskSummary.openCount) : "Unavailable"} icon="clipboard" tone="info" />
      </View>
      {!taskSummary?.available && (
        <Text style={{ color: t.textMuted, fontSize: 12, marginTop: 6 }}>
          Task summary unavailable beyond the safe history limit.
        </Text>
      )}

      {/* Collections per collector */}
      <SectionTitle>Collections by collector · {rangeLabel(range)}</SectionTitle>
      {dashboardActivity?.tooMany ? (
        <Empty icon="alert-circle-outline" text="Too many collections in this period to summarize safely. Choose a shorter period or review Collections." />
      ) : collectorChart.length === 0 ? (
        <Empty icon="cash-outline" text={`No collections ${rangeLabel(range).toLowerCase()}.`} />
      ) : (
        <Card>
          <BarChart
            data={collectorChart.map((c, i) => ({
              value: Math.round(c.total / 100),
              label: shortName(c.name),
              frontColor: barPalette[i % barPalette.length],
              topLabelComponent: () => (
                <Text style={[s.barTop, { color: t.text }]}>{formatMoney(c.total, c.currency)}</Text>
              ),
            }))}
            barWidth={38}
            spacing={16}
            roundedTop
            roundedBottom
            hideRules
            yAxisThickness={0}
            xAxisThickness={0}
            noOfSections={3}
            xAxisLabelTextStyle={{ color: t.textMuted, fontSize: 10, fontWeight: "700" }}
            isAnimated
          />
        </Card>
      )}

      {/* Open tasks per field operator */}
      <SectionTitle>Open tasks · per field operator</SectionTitle>
      {!taskSummary?.available ? (
        <Empty icon="alert-circle-outline" text="Task summary unavailable beyond the safe history limit." />
      ) : openByField.length === 0 ? (
        <Empty icon="checkmark-done-outline" text="No open tasks. All clear." />
      ) : (
        <Card>
          {openByField.map((row, i) => (
            <View key={row.name} style={[s.fieldRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
              <View style={s.fieldLeft}>
                <View style={[s.fieldAvatar, { backgroundColor: t.violetSoft }]}>
                  <Text style={[s.fieldAvatarText, { color: t.violet }]}>{initials(row.name)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.fieldName, { color: t.text }]} numberOfLines={1}>{row.name}</Text>
                  <Text style={[s.fieldSub, { color: t.textMuted }]}>
                    {row.inProg} in progress · {row.todo} to do
                  </Text>
                </View>
              </View>
              <View style={[s.fieldBarWrap, { backgroundColor: t.surfaceAlt }]}>
                <View
                  style={[
                    s.fieldBar,
                    {
                      width: `${Math.min(100, (row.open / Math.max(...openByField.map((r) => r.open), 1))) * 100}%`,
                      backgroundColor: t.auroraB,
                    },
                  ]}
                />
              </View>
              <Text style={[s.fieldCount, { color: t.auroraA }]}>{row.open}</Text>
            </View>
          ))}
        </Card>
      )}

      {/* Expenses breakdown for range */}
      {canViewExpenses && <>
      <SectionTitle>Expenses · {rangeLabel(range)}</SectionTitle>
      <Card>
        <View style={s.expenseRow}>
          <Text style={[s.expenseLabel, { color: t.textMuted }]}>USD</Text>
          <Text style={[s.expenseValue, { color: t.text }]}>
            {expenseUsd === null
              ? expensesSummary ? "Unavailable" : "—"
              : formatMoney(expenseUsd, "USD")}
          </Text>
        </View>
        <View style={s.expenseRow}>
          <Text style={[s.expenseLabel, { color: t.textMuted }]}>LBP</Text>
          <Text style={[s.expenseValue, { color: t.text }]}>
            {expenseLbp === null
              ? expensesSummary ? "Unavailable" : "—"
              : formatMoney(expenseLbp, "LBP")}
          </Text>
        </View>
      </Card>
      </>}

      {/* Alerts */}
      <SectionTitle right={<Text style={[s.alertCount, { color: t.textMuted }]}>{alerts.length}</Text>}>
        Alerts & issues
      </SectionTitle>
      {alerts.length === 0 ? (
        <Empty icon="shield-checkmark-outline" text="All clear. No issues right now." />
      ) : (
        alerts.map((a, i) => (
          <Card
            key={i}
            style={a.route ? undefined : { opacity: 0.9 }}
            onPress={a.route ? () => router.navigate(a.route as never) : undefined}
          >
            <View style={s.alertRow}>
              <View style={[s.alertIcon, { backgroundColor: `${a.color}22` }]}>
                <Icon name={a.icon as never} size={18} color={a.color} />
              </View>
              <Text style={[s.alertText, { color: t.text }]}>{a.text}</Text>
              {a.route ? <Icon name="chevron-forward" size={16} color={t.textMuted} /> : null}
            </View>
          </Card>
        ))
      )}

      {/* Activity feed */}
      <SectionTitle>Recent activity</SectionTitle>
      {(events ?? []).length === 0 ? (
        <Empty icon="pulse-outline" text="Nothing happened yet." />
      ) : (
        <Card>
          {(events ?? []).map((e, i) => (
            <View key={e._id} style={[s.eventRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}>
              <View style={[s.eventDot, { backgroundColor: t.auroraA }]} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.eventText, { color: t.text }]} numberOfLines={2}>
                  {e.summary || e.type}
                </Text>
                <Text style={[s.eventTime, { color: t.textMuted }]}>{timeAgo(e.at)}</Text>
              </View>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

function rangeLabel(r: Range): string {
  return r === "day" ? "today" : r === "week" ? "this week" : "this month";
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "there";
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => (p[0] ?? "").toUpperCase())
    .join("");
}

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}. ${parts[parts.length - 1]}` : parts[0];
}

const s = StyleSheet.create({
  hero: {
    borderRadius: radius.lg,
    marginBottom: 12,
    padding: 16,
    // Leave room for the floating profile chip (38px + 16 margin) so the
    // station chip is never overlapped by it.
    paddingRight: 58,
    borderWidth: 1,
  },
  heroRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  heroOverlay: { flex: 1, gap: 2 },
  heroChip: { marginLeft: 10, maxWidth: 110 },
  greet: { fontSize: typeScale.xl, fontWeight: "800" },
  greetSub: { fontSize: typeScale.sm, marginTop: 2 },
  heroMoney: { fontSize: typeScale.lg, fontWeight: "800", marginTop: 8 },
  heroMoneySub: { fontSize: typeScale.xs, fontWeight: "600" },
  rangeRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  rangeChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: "center",
  },
  rangeText: { fontSize: typeScale.sm, fontWeight: "700" },
  alertCount: { fontSize: typeScale.sm, fontWeight: "700" },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  alertIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  alertText: { fontSize: typeScale.sm, fontWeight: "600", flex: 1 },
  fieldRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 },
  fieldLeft: { flexDirection: "row", alignItems: "center", gap: 9, flex: 5 },
  fieldAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  fieldAvatarText: { fontSize: 12, fontWeight: "800" },
  fieldName: { fontSize: typeScale.sm, fontWeight: "700" },
  fieldSub: { fontSize: typeScale.xs },
  fieldBarWrap: {
    flex: 3,
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  fieldBar: { height: 6, borderRadius: 3 },
  fieldCount: { fontSize: typeScale.md, fontWeight: "800", width: 28, textAlign: "right" },
  expenseRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 7,
  },
  expenseLabel: { fontSize: typeScale.sm, fontWeight: "700" },
  expenseValue: { fontSize: typeScale.md, fontWeight: "800" },
  eventRow: { flexDirection: "row", gap: 10, paddingVertical: 8 },
  eventDot: { width: 7, height: 7, borderRadius: 4, marginTop: 5 },
  eventText: { fontSize: typeScale.sm },
  eventTime: { fontSize: typeScale.xs },
  barTop: { fontSize: 9, fontWeight: "700", marginBottom: 2 },
});
