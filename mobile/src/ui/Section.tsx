import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useUiTheme, space, type, type UiColors } from "./theme";

interface Props {
  title: string;
  /** Optional right-aligned link ("See all", "View map"). */
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}

/** Section header + content, with the 16px rhythm used across the screen. */
export function Section({ title, action, children }: Props) {
  const { styles } = useUiTheme(createStyles);
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {action ? (
          <Pressable
            onPress={action.onPress}
            accessibilityRole="link"
            accessibilityLabel={action.label}
            hitSlop={12}
            style={styles.action}
          >
            <Text style={styles.actionText}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  wrap: { gap: space.md },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
    minHeight: 24,
  },
  title: { ...type.sectionTitle, color: color.text, flexShrink: 1 },
  action: {
    minHeight: 24,
    justifyContent: "center",
    paddingLeft: space.md,
  },
  actionText: { ...type.label, fontWeight: "600", color: color.accent },
  });
}
