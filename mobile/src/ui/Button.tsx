import { memo, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { PressableScale } from "./PressableScale";
import { useUiTheme, withAlpha } from "./theme";

type Variant = "primary" | "outline" | "icon" | "ghost";

interface Props {
  title: string;
  onPress: () => void;
  variant?: Variant;
  icon?: React.ComponentProps<typeof Ionicons>["name"];
  loading?: boolean;
  disabled?: boolean;
  style?: { flex?: number; minWidth?: number };
  accessibilityLabel?: string;
}

/**
 * Single button language for the dashboard screens.
 * - 44px tall, radius 14, teal primary / teal-outlined secondary / 44x44 icon.
 * - Disabled is 40% opacity AND not pressable.
 */
export const Button = memo(function Button({
  title,
  onPress,
  variant = "primary",
  icon,
  loading,
  disabled,
  style,
  accessibilityLabel,
}: Props) {
  const { color } = useUiTheme();
  const isIcon = variant === "icon";
  const inactive = Boolean(disabled || loading);

  const fg =
    variant === "primary"
      ? color.onAccent
      : variant === "outline"
        ? color.accent
        : color.textDim;

  const body: ReactNode = loading ? (
    <ActivityIndicator size="small" color={fg} />
  ) : (
    <View style={styles.content}>
      {icon ? <Ionicons name={icon} size={isIcon ? 20 : 17} color={fg} /> : null}
      {isIcon ? null : (
        <Text numberOfLines={1} style={[styles.label, { color: fg }]}>
          {title}
        </Text>
      )}
    </View>
  );

  return (
    <PressableScale
      onPress={onPress}
      disabled={inactive}
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      style={[
        styles.base,
        isIcon && styles.iconBase,
        variant === "primary" && { backgroundColor: color.accent },
        variant === "outline" && {
          borderWidth: 1,
          borderColor: withAlpha(color.accent, 0.35),
        },
        variant === "icon" && {
          borderWidth: 1,
          borderColor: color.border,
        },
        variant === "ghost" && { borderWidth: 1, borderColor: color.border },
        inactive && { opacity: 0.4 },
        style,
      ]}
    >
      {body}
    </PressableScale>
  );
});

const styles = StyleSheet.create({
  base: {
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    minWidth: 44,
  },
  iconBase: {
    width: 44,
    height: 44,
    paddingHorizontal: 0,
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    maxWidth: "100%",
  },
  label: { fontSize: 14, fontWeight: "700", flexShrink: 1 },
});
