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

function useShimmer() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(0.4);

  useEffect(() => {
    runOnUI(startShimmer)(opacity, !reduced);
  }, [opacity, reduced]);

  return useAnimatedStyle(() => ({ opacity: opacity.value }));
}

function Block({ height, radius }: { height: number; radius?: number }) {
  const { color } = useUiTheme();
  const shimmer = useShimmer();
  return (
    <Animated.View
      style={[
        { height, borderRadius: radius ?? surface.card, backgroundColor: color.card },
        shimmer,
      ]}
    />
  );
}

/** Same geometry as the real screen so content does not jump on load. */
export function HomeSkeleton() {
  return (
    <View style={styles.wrap}>
      <Block height={148} radius={surface.hero} />
      <Block height={52} radius={surface.pill} />
      <View style={styles.kpiRow}>
        <Block height={132} />
        <Block height={132} />
      </View>
      <View style={styles.kpiRow}>
        <Block height={132} />
        <Block height={132} />
      </View>
      <Block height={120} />
      <Block height={88} />
      <Block height={88} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.lg, padding: space.lg },
  kpiRow: { flexDirection: "row", gap: space.md },
});
