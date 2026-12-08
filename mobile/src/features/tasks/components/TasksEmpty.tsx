import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useUiTheme, space, type, withAlpha, type UiColors } from "@/ui/theme";

export function TasksEmpty({ mode }: { mode: "open" | "done" }) {
  const { color, styles } = useUiTheme(createStyles);
  const done = mode === "done";
  const tone = done ? color.blue : color.green;
  return (
    <View style={styles.wrap}>
      <View style={[styles.icon, { backgroundColor: withAlpha(tone, 0.15) }]}>
        <Ionicons name={done ? "time-outline" : "checkmark-done"} size={30} color={tone} />
      </View>
      <Text style={styles.title}>{done ? "Nothing here yet" : "All caught up"}</Text>
      <Text style={styles.body}>
        {done ? "Completed tasks will show up here." : "No open tasks for this filter."}
      </Text>
    </View>
  );
}

export function FilteredEmpty({ text }: { text: string }) {
  const { styles } = useUiTheme(createStyles);
  return (
    <View style={styles.wrap}>
      <Text style={styles.body}>{text}</Text>
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  icon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space.xs,
  },
  title: { ...type.cardTitle, color: color.text },
  body: { ...type.body, color: color.textDim, textAlign: "center", lineHeight: 20 },
  });
}
