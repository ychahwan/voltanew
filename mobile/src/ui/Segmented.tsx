import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "./theme";

export interface SegmentedOption<T extends string> {
  key: T;
  label: string;
}

interface Props<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  accessibilityLabel?: string;
}

const HEIGHT = 44;
const PADDING = 4;

/** UI-thread write: JS render code never touches a shared value directly. */
function moveHighlight(position: SharedValue<number>, index: number, animated: boolean) {
  "worklet";
  position.value = animated ? withSpring(index, { damping: 18, stiffness: 220 }) : index;
}

/**
 * One pill container with a single highlight that springs between options.
 * The highlight is measured with `onLayout`, never hardcoded.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: Props<T>) {
  const { color, styles } = useUiTheme(createStyles);
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((option) => option.key === value),
  );
  const itemWidth = width > 0 ? (width - PADDING * 2) / options.length : 0;

  const position = useSharedValue(index);

  // Shared-value writes happen on the UI thread, never in the effect body.
  useEffect(() => {
    runOnUI(moveHighlight)(position, index, !reduced);
  }, [index, position, reduced]);

  const highlightStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * itemWidth }],
  }));

  const select = useCallback(
    (key: T) => {
      if (key === value) return;
      // Selection feedback only — never on every render.
      void Haptics.selectionAsync().catch(() => {});
      onChange(key);
    },
    [onChange, value],
  );

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={styles.container}
    >
      {itemWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.highlight,
            { width: itemWidth },
            highlightStyle,
          ]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => select(option.key)}
            style={styles.option}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                { color: selected ? color.text : color.textDim },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: surface.pill,
    padding: PADDING,
    height: HEIGHT + PADDING * 2,
  },
  highlight: {
    position: "absolute",
    left: PADDING,
    top: PADDING,
    bottom: PADDING,
    borderRadius: surface.pill,
    backgroundColor: withAlpha(color.accent, 0.18),
  },
  option: {
    flex: 1,
    height: HEIGHT,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xs,
  },
  label: { ...type.label, fontSize: 14, fontWeight: "600" },
  });
}
