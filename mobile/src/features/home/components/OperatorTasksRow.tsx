import { memo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "@/ui/PressableScale";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";
import type { OperatorSummary } from "../types";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => (part[0] ?? "").toUpperCase()).join("") || "?";
}

interface Props {
  operator: OperatorSummary;
  onPress?: () => void;
}

/**
 * Open-task load per field operator. Progress is "started / open" because the
 * backend only exposes OPEN tasks per assignee (completed counts would need a
 * new query — see TODO in useHomeSummary).
 */
export const OperatorTasksRow = memo(function OperatorTasksRow({
  operator,
  onPress,
}: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const progress =
    operator.total > 0 ? Math.min(1, operator.inProgress / operator.total) : 0;
  const width = progress === 0 ? 0 : Math.max(0.04, progress);
  const ratio = `${operator.inProgress}/${operator.total}`;

  const content = (
    <View style={styles.row}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initials(operator.name)}</Text>
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1}>
          {operator.name}
        </Text>
        <Text style={styles.caption} numberOfLines={1}>
          {operator.inProgress} in progress · {operator.todo} to do
        </Text>
        <View style={styles.track}>
          {width > 0 ? (
            <View style={[styles.fill, { width: `${width * 100}%` }]} />
          ) : null}
        </View>
      </View>
      <View style={styles.right}>
        <Text style={styles.ratio}>{ratio}</Text>
        <Ionicons name="chevron-forward" size={14} color={color.textDim} />
      </View>
    </View>
  );

  const label = `${operator.name}, ${operator.inProgress} of ${operator.total} open tasks in progress`;

  if (!onPress) {
    return (
      <View style={styles.card} accessible accessibilityLabel={label}>
        {content}
      </View>
    );
  }

  return (
    <PressableScale onPress={onPress} accessibilityLabel={label} style={styles.card}>
      {content}
    </PressableScale>
  );
});

export const NoOpenTasksRow = memo(function NoOpenTasksRow() {
  const { color, styles } = useUiTheme(createStyles);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={[styles.avatar, { backgroundColor: withAlpha(color.green, 0.15) }]}>
          <Ionicons name="checkmark" size={18} color={color.green} />
        </View>
        <Text style={styles.name}>No open tasks. Nice work.</Text>
      </View>
    </View>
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
  },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: withAlpha(color.purple, 0.18),
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 13, fontWeight: "800", color: color.purple },
  body: { flex: 1, minWidth: 0, gap: 3 },
  name: { ...type.rowTitle, color: color.text, flexShrink: 1 },
  caption: { ...type.caption, color: color.textDim },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: color.track,
    overflow: "hidden",
    marginTop: 4,
  },
  fill: { height: 6, borderRadius: 3, backgroundColor: color.blue },
  right: { alignItems: "flex-end", gap: 2, minWidth: 44 },
  ratio: { fontSize: 15, fontWeight: "700", color: color.text },
  });
}
