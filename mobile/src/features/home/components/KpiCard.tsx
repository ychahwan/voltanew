import { memo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatMoney, formatTotals } from "@/lib/money";
import type { IconName } from "@/components/ui";
import { PressableScale } from "@/ui/PressableScale";
import { Sparkline } from "@/ui/Sparkline";
import { useCountUp } from "@/ui/useCountUp";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import { kpiTrendLayout } from "../layout";
import type { CurrencyTotal, TrendSeries } from "../types";

interface Props {
  label: string;
  icon: IconName;
  tone: string;
  /** Money tile: integer cents per currency (never summed together). */
  totals?: CurrencyTotal[];
  /** Plain counter tile (open tasks) — takes precedence over `totals`. */
  count?: number;
  trend: TrendSeries;
  onPress?: () => void;
  animate: boolean;
  loading?: boolean;
}

/**
 * One KPI tile. The displayed number is `totals[0]` counted up; any other
 * currency is shown underneath rather than summed in (currencies are never
 * added together).
 */
export const KpiCard = memo(function KpiCard({
  label,
  icon,
  tone,
  totals,
  count,
  trend,
  onPress,
  animate,
  loading = false,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const [chartWidth, setChartWidth] = useState(0);
  const chartLayout = kpiTrendLayout(trend.available);
  const isCount = typeof count === "number";
  const primary = totals?.[0];
  const animated = useCountUp(isCount ? count : (primary?.total ?? 0), animate);
  const rest = (totals ?? []).slice(1);
  const value = loading
    ? "Loading…"
    : isCount
    ? String(animated)
    : primary
      ? formatMoney(animated, primary.currency)
      : "$0";
  const restText = rest
    .map((entry) => formatMoney(entry.total, entry.currency))
    .join(" · ");

  const body = (
    <>
      <View style={styles.topRow}>
        <View style={[styles.iconBox, { backgroundColor: withAlpha(tone, 0.15) }]}>
          <Ionicons name={icon} size={18} color={tone} />
        </View>
        {onPress ? (
          <Ionicons name="chevron-forward" size={16} color={color.textDim} />
        ) : null}
      </View>
      <Text
        style={[styles.value, { color: tone }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.55}
      >
        {value}
      </Text>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      {restText ? (
        <Text style={styles.rest} numberOfLines={1}>
          {restText}
        </Text>
      ) : null}
      {chartLayout.visible ? (
        <View
          style={[styles.chart, { height: chartLayout.height }]}
          onLayout={(event) => setChartWidth(event.nativeEvent.layout.width)}
        >
          <Sparkline
            points={trend.points}
            width={chartWidth}
            height={chartLayout.height}
            color={tone}
            areaOpacity={0.2}
          />
        </View>
      ) : null}
    </>
  );

  const accessibilityLabel = loading
    ? `${label}, loading`
    : isCount
    ? `${label}, ${count}`
    : `${label}, ${formatTotals(totals ?? [])}`;
  const accessibilityHint = trend.available
    ? "Trend chart available"
    : "Trend data is not available yet";

  if (!onPress) {
    return (
      <View
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        style={styles.card}
      >
        {body}
      </View>
    );
  }

  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={styles.card}
    >
      {body}
    </PressableScale>
  );
});

function createStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.xs,
    minHeight: 132,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: space.sm,
    minHeight: 24,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: surface.icon,
    alignItems: "center",
    justifyContent: "center",
  },
  value: { ...type.kpiValue },
  label: { ...type.label, color: color.textDim },
  rest: { fontSize: 11, color: color.textDim },
  chart: { marginTop: space.sm, justifyContent: "flex-end" },
  });
}
