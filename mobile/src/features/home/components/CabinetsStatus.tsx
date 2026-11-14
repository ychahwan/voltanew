import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "@/ui/PressableScale";
import { Section } from "@/ui/Section";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import type { CabinetAttentionItem, CabinetsSummary } from "../types";

interface Props {
  data: CabinetsSummary | null;
  loading?: boolean;
  /** Only provided when the app actually has a map screen to open. */
  onOpenMap?: () => void;
  onOpenCabinet?: (id: string) => void;
}

const SEGMENTS = [
  { key: "online", label: "Online", colorKey: "green" },
  { key: "warning", label: "Warning", colorKey: "amber" },
  { key: "offline", label: "Offline", colorKey: "rose" },
] as const;

export const CabinetsStatus = memo(function CabinetsStatus({
  data,
  loading = false,
  onOpenMap,
  onOpenCabinet,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  if (!data) {
    return (
      <Section title="Cabinets status">
        <View style={styles.card}>
          <Text style={styles.unavailable}>
            {loading ? "Loading cabinet totals…" : "Cabinet totals are unavailable right now."}
          </Text>
        </View>
      </Section>
    );
  }

  const segments = SEGMENTS.map((segment) => ({
    ...segment,
    count: data[segment.key],
    tone: color[segment.colorKey],
  }));
  const total = segments.reduce((sum, segment) => sum + segment.count, 0);

  return (
    <Section
      title="Cabinets status"
      action={onOpenMap ? { label: "View map", onPress: onOpenMap } : undefined}
    >
      <View style={styles.card}>
        <View style={styles.summaryRow}>
          <View style={styles.totalBlock}>
            <Text style={styles.total}>{data.total}</Text>
            <Text style={styles.totalCaption}>cabinets total</Text>
          </View>
          <View style={styles.healthyChip}>
            <Ionicons name="shield-checkmark" size={12} color={color.green} />
            <Text style={styles.healthyText}>{data.healthyPct}% healthy</Text>
          </View>
        </View>

        <View
          style={styles.bar}
          accessibilityLabel={`${data.online} online, ${data.warning} warning, ${data.offline} offline of ${data.total} cabinets`}
        >
          {total === 0 ? (
            <View style={[styles.segment, styles.track]} />
          ) : (
            segments
              .filter((segment) => segment.count > 0)
              .map((segment) => (
                <View
                  key={segment.key}
                  style={[
                    styles.segment,
                    { flex: segment.count, backgroundColor: segment.tone },
                  ]}
                />
              ))
          )}
        </View>

        <View style={styles.legend}>
          {segments.map((segment) => (
            <View key={segment.key} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: segment.tone }]} />
              <Text style={styles.legendText}>
                {segment.count} {segment.label}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <Text style={styles.attentionLabel}>Needs attention</Text>

      {data.attention.length === 0 ? (
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: withAlpha(color.green, 0.15) }]}>
              <Ionicons name="checkmark" size={20} color={color.green} />
            </View>
            <Text style={styles.rowTitle}>All cabinets are healthy</Text>
          </View>
        </View>
      ) : (
        data.attention.map((item) => (
          <AttentionRow
            key={item.id}
            item={item}
            onPress={onOpenCabinet ? () => onOpenCabinet(item.id) : undefined}
          />
        ))
      )}
    </Section>
  );
});

const AttentionRow = memo(function AttentionRow({
  item,
  onPress,
}: {
  item: CabinetAttentionItem;
  onPress?: () => void;
}) {
  const { color, styles } = useUiTheme(createStyles);
  const tone = item.status === "offline" ? color.rose : color.amber;
  const content = (
    <View style={styles.row}>
      <View style={[styles.iconBox, { backgroundColor: withAlpha(tone, 0.15) }]}>
        <Ionicons name="flash" size={18} color={tone} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={styles.rowCaption} numberOfLines={1}>
          {item.detail}
        </Text>
      </View>
      <Text style={[styles.load, { color: item.status === "offline" ? color.rose : color.amber }]}>
        {typeof item.loadPct === "number" ? `${item.loadPct}%` : "—"}
      </Text>
    </View>
  );

  if (!onPress) return <View style={styles.card}>{content}</View>;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={`${item.name}, ${item.detail}`}
      style={styles.card}
    >
      {content}
    </PressableScale>
  );
});

function createStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.md,
  },
  unavailable: { ...type.label, color: color.textDim },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  totalBlock: { gap: 2, flexShrink: 1 },
  total: { ...type.kpiValue, color: color.text },
  totalCaption: { ...type.caption, color: color.textDim },
  healthyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: withAlpha(color.green, 0.15),
    borderRadius: surface.pill,
    paddingHorizontal: space.sm + 2,
    paddingVertical: 4,
  },
  healthyText: { fontSize: 12, fontWeight: "700", color: color.green },
  bar: { flexDirection: "row", height: 8, gap: 3, borderRadius: 4, overflow: "hidden" },
  segment: { height: 8, borderRadius: 4 },
  track: { flex: 1, backgroundColor: color.track },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { ...type.caption, color: color.textDim },
  attentionLabel: { ...type.caption, fontWeight: "600", color: color.textDim },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: surface.icon,
    alignItems: "center",
    justifyContent: "center",
  },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { ...type.rowTitle, color: color.text },
  rowCaption: { ...type.caption, color: color.textDim },
  load: { fontSize: 15, fontWeight: "700" },
  });
}
