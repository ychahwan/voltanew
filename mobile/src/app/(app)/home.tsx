import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { QueryBoundary } from "@/components/QueryBoundary";
import { useAccountMenu } from "@/components/useAccountMenu";
import { Segmented } from "@/ui/Segmented";
import { Section } from "@/ui/Section";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import { HeroCard } from "@/features/home/components/HeroCard";
import { KpiCard } from "@/features/home/components/KpiCard";
import { CabinetsStatus } from "@/features/home/components/CabinetsStatus";
import {
  CollectorRow,
  ListCard,
  NoCollectionsRow,
} from "@/features/home/components/CollectorRow";
import {
  NoOpenTasksRow,
  OperatorTasksRow,
} from "@/features/home/components/OperatorTasksRow";
import { useHomeSummary } from "@/features/home/useHomeSummary";
import type { CurrencyTotal, PeriodKey, TrendSeries } from "@/features/home/types";
import type { IconName } from "@/components/ui";

interface Kpi {
  key: string;
  label: string;
  icon: IconName;
  tone: string;
  totals?: CurrencyTotal[];
  count?: number;
  loading?: boolean;
  trend: TrendSeries;
  onPress?: () => void;
}

const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
];

/**
 * Tenant-admin home. Composition only — every number comes from
 * `useHomeSummary`, so the hero, the KPI cards and the collector list can
 * never disagree.
 */
export default function Home() {
  // Scoped boundary: a regressed/missing server function must not blank the
  // whole app — only this screen falls back, with a retry.
  return (
    <QueryBoundary>
      <HomeScreen />
    </QueryBoundary>
  );
}

function HomeScreen() {
  const { color, styles } = useUiTheme(createStyles);
  const [period, setPeriod] = useState<PeriodKey>("today");
  const summary = useHomeSummary(period);
  const { open: openAccount } = useAccountMenu();

  // Route note: mobile has no finance/bills list for staff and no Network Map
  // screen, so those affordances are intentionally omitted rather than
  // pointing at routes this role cannot open.
  const openTasks = () => router.navigate("/(app)/tasks");
  const openApprovals = () => router.navigate("/(app)/approvals");

  const kpis: Kpi[] = useMemo(
    () => [
      {
        key: "collected",
        label: "Collected",
        icon: "checkmark-done" as const,
        tone: color.green,
        totals: summary.collected,
        loading: summary.collectionActivityLoading,
        trend: summary.trend.collected,
      },
      {
        key: "pending",
        label: "Pending",
        icon: "hourglass" as const,
        tone: color.amber,
        totals: summary.pending,
        loading: summary.collectionTotalsLoading,
        trend: summary.trend.pending,
        onPress: openApprovals,
      },
      {
        key: "expenses",
        label: "Expenses",
        icon: "cart" as const,
        tone: color.rose,
        totals: summary.expenses,
        loading: summary.expensesLoading,
        trend: summary.trend.expenses,
      },
      {
        key: "tasks",
        label: "Open tasks",
        icon: "clipboard" as const,
        tone: color.blue,
        count: summary.openTasks,
        loading: summary.taskSummaryLoading,
        trend: summary.trend.tasks,
        onPress: openTasks,
      },
    ],
    [summary, color],
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={summary.isRefreshing}
            onRefresh={() => void summary.refetch()}
            tintColor={color.accent}
            colors={[color.accent]}
          />
        }
      >
        {summary.isError ? (
          <Pressable
            onPress={() => void summary.refetch()}
            accessibilityRole="button"
            accessibilityLabel="Could not refresh. Tap to retry."
            style={styles.banner}
          >
            <Ionicons name="cloud-offline-outline" size={16} color={color.rose} />
            <Text style={styles.bannerText}>Couldn&apos;t refresh. Tap to retry.</Text>
          </Pressable>
        ) : null}

        <Reveal index={0}>
          <HeroCard
            firstName={summary.firstName}
            roleLabel={summary.roleLabel}
            stationStatus={summary.stationStatus}
            periodLabel={summary.periodLabel}
            collected={summary.collected}
            delta={summary.deltaCollected}
            loading={summary.collectionActivityLoading}
            animate
            onOpenAccount={openAccount}
          />
        </Reveal>

        <Reveal index={1}>
          <Segmented
            options={PERIOD_OPTIONS}
            value={period}
            onChange={setPeriod}
            accessibilityLabel="Reporting period"
          />
        </Reveal>

        <Reveal index={2}>
          <View style={styles.kpiRows}>
            {[kpis.slice(0, 2), kpis.slice(2, 4)].map((row, rowIndex) => (
              <View key={rowIndex} style={styles.kpiRow}>
                {row.map((kpi) => (
                  <KpiCard
                    key={kpi.key}
                    label={kpi.label}
                    icon={kpi.icon}
                    tone={kpi.tone}
                    totals={kpi.totals}
                    count={kpi.count}
                    trend={kpi.trend}
                    onPress={kpi.onPress}
                    loading={kpi.loading}
                    animate
                  />
                ))}
              </View>
            ))}
          </View>
        </Reveal>

        <Reveal index={3}>
          {/* No mobile Network Map route exists yet, so the map link and the
              per-cabinet tap stay hidden rather than pointing at a dead end. */}
          <CabinetsStatus data={summary.cabinets} loading={summary.cabinetSummaryLoading} />
        </Reveal>

        <Reveal index={4}>
          <Section title="Collections by collector" action={{ label: "Approvals", onPress: openApprovals }}>
            <ListCard>
              {summary.collectionActivityLoading ? (
                <Text style={styles.loadingText}>Loading collection activity…</Text>
              ) : summary.collectors.length === 0 ? (
                <NoCollectionsRow periodLabel={summary.periodLabel} />
              ) : (
                summary.collectors.map((collector) => (
                  <CollectorRow key={collector.id} collector={collector} />
                ))
              )}
            </ListCard>
          </Section>
        </Reveal>

        <Reveal index={5}>
          <Section title="Open tasks by field operator" action={{ label: "See all", onPress: openTasks }}>
            {summary.taskSummaryLoading ? (
              <Text style={styles.loadingText}>Loading task summary…</Text>
            ) : summary.operators.length === 0 ? (
              <NoOpenTasksRow />
            ) : (
              <View style={styles.operatorList}>
                {summary.operators.map((operator) => (
                  <OperatorTasksRow key={operator.id} operator={operator} onPress={openTasks} />
                ))}
              </View>
            )}
          </Section>
        </Reveal>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * One-time fade/slide on first mount (40ms stagger). Re-renders — including a
 * pull-to-refresh — never replay it, because the value settles at 1.
 */
function revealIn(progress: SharedValue<number>, delay: number, animated: boolean) {
  "worklet";
  progress.value = animated ? withDelay(delay, withTiming(1, { duration: 280 })) : 1;
}

function Reveal({ index, children }: { index: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    runOnUI(revealIn)(progress, index * 40, !reduced);
  }, [index, progress, reduced]);

  const style = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 8 }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  content: {
    padding: space.lg,
    gap: space.lg,
    paddingBottom: space.xxl,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    backgroundColor: withAlpha(color.rose, 0.12),
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: withAlpha(color.rose, 0.3),
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    minHeight: 44,
  },
  bannerText: { ...type.label, color: color.rose, flexShrink: 1 },
  loadingText: { ...type.caption, color: color.textDim, paddingVertical: space.sm },
  kpiRows: { gap: space.md },
  kpiRow: { flexDirection: "row", gap: space.md },
  operatorList: { gap: space.md },
  });
}
