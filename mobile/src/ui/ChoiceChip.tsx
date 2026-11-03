import { memo } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import * as Haptics from "expo-haptics";
import { useUiTheme, surface, withAlpha } from "./theme";

interface Props {
  label: string;
  selected: boolean;
  onPress: () => void;
  /**
   * `accent` (default) tints the selected pill teal. `neutral` keeps the
   * selected state greyscale for screens where the accent is reserved for
   * the primary action / active tab.
   */
  tone?: "accent" | "neutral";
}

/**
 * Filter pill: 44px tall so it clears the minimum touch target (the old
 * `Text onPress` chips were ~30px and invisible to screen readers).
 */
export const ChoiceChip = memo(function ChoiceChip({
  label,
  selected,
  onPress,
  tone = "accent",
}: Props) {
  const { color } = useUiTheme();
  const neutral = tone === "neutral";
  const backgroundColor = selected
    ? neutral
      ? withAlpha(color.text, 0.08)
      : withAlpha(color.accent, 0.16)
    : color.card;
  const borderColor = selected
    ? neutral
      ? withAlpha(color.text, 0.16)
      : withAlpha(color.accent, 0.4)
    : color.border;
  const textColor = selected ? (neutral ? color.text : color.accent) : color.textDim;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={() => {
        if (selected) return;
        void Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={[styles.chip, { backgroundColor, borderColor }]}
    >
      <Text numberOfLines={1} style={[styles.label, { color: textColor }]}>
        {label}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    borderRadius: surface.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontSize: 14, fontWeight: "600" },
});
