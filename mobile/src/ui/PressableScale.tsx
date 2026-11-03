import { memo, useCallback, type ReactNode } from "react";
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface Props {
  children: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: PressableProps["accessibilityRole"];
  accessibilityState?: PressableProps["accessibilityState"];
  hitSlop?: PressableProps["hitSlop"];
}

/**
 * Pressable that springs to 0.97 while held. Respects "reduce motion" by
 * staying at scale 1 — the press still registers, it just does not move.
 */
export const PressableScale = memo(function PressableScale({
  children,
  onPress,
  style,
  disabled,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = "button",
  accessibilityState,
  hitSlop,
}: Props) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);

  const handlePressIn = useCallback(() => {
    if (reduced) return;
    scale.value = withSpring(0.97, { damping: 15, stiffness: 300 });
  }, [reduced, scale]);

  const handlePressOut = useCallback(() => {
    if (reduced) return;
    scale.value = withSpring(1, { damping: 15, stiffness: 300 });
  }, [reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled), ...accessibilityState }}
      style={[style, animatedStyle] as StyleProp<ViewStyle>}
    >
      {children}
    </AnimatedPressable>
  );
});
