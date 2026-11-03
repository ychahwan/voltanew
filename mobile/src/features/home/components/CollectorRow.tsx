import { memo, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatTotals } from "@/lib/money";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import type { CollectorSummary } from "../types";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => (part[0] ?? "").toUpperCase()).join("") || "?";
}

export const CollectorRow = memo(function CollectorRow({
  collector,
}: {
  collector: CollectorSummary;
}) {
  const { styles } = useUiTheme(createRowStyles);
  const amount = formatTotals(collector.totals);
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`${collector.name}, ${amount} collected`}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(collector.name)}</Text>
      </View>
      <Text style={styles.name} numberOfLines={1}>
        {collector.name}
      </Text>
      <Text style={styles.amount} numberOfLines={1}>
        {amount}
      </Text>
    </View>
  );
});

export const NoCollectionsRow = memo(function NoCollectionsRow({
  periodLabel,
}: {
  periodLabel: string;
}) {
  const { color, styles } = useUiTheme(createRowStyles);
  return (
    <View style={styles.row}>
      <View style={[styles.avatar, { backgroundColor: withAlpha(color.textDim, 0.15) }]}>
        <Ionicons name="cash-outline" size={18} color={color.textDim} />
      </View>
      <View style={styles.emptyBody}>
        <Text style={styles.name}>No collections {periodLabel}</Text>
        <Text style={styles.caption}>
          They&apos;ll appear here as your team records them.
        </Text>
      </View>
    </View>
  );
});

function createRowStyles(color: UiColors) {
  return StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm,
    minHeight: 44,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: withAlpha(color.green, 0.15),
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 13, fontWeight: "800", color: color.green },
  name: { ...type.rowTitle, color: color.text, flex: 1, minWidth: 0 },
  amount: { fontSize: 15, fontWeight: "700", color: color.green },
  emptyBody: { flex: 1, minWidth: 0, gap: 2 },
  caption: { ...type.caption, color: color.textDim },
  });
}

/** Shared card shell so rows and empty rows look identical. */
export const ListCard = memo(function ListCard({
  children,
}: {
  children: ReactNode;
}) {
  const { styles } = useUiTheme(createCardStyles);
  return <View style={styles.card}>{children}</View>;
});

function createCardStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    paddingHorizontal: space.lg,
    paddingVertical: space.xs,
  },
  });
}
