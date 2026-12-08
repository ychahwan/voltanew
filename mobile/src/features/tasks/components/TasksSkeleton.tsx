import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useUiTheme, space, surface } from "@/ui/theme";

function startShimmer(opacity: SharedValue<number>, animated: boolean) {
  "worklet";
  opacity.value = animated
    ? withRepeat(withTiming(0.8, { duration: 700 }), -1, true)
    : 0.6;
}

function Block({ height, radius = surface.card }: { height: number; radius?: number }) {
  const { color } = useUiTheme();
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.4);

  useEffect(() => {
    runOnUI(startShimmer)(opacity, !reduced);
  }, [opacity, reduced]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[{ height, borderRadius: radius, backgroundColor: color.card }, style]}
    />
  );
}

/** Header + segmented + chips + two card placeholders, same geometry. */
export function TasksSkeleton() {
  return (
    <View style={styles.wrap}>
      <Block height={62} radius={12} />
      <Block height={52} radius={surface.pill} />
      <View style={styles.chips}>
        <Block height={44} radius={surface.pill} />
        <Block height={44} radius={surface.pill} />
      </View>
      <Block height={190} />
      <Block height={190} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg, padding: space.lg },
  chips: { flexDirection: "row", gap: space.sm },
});
