import { useEffect, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  runOnUI,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { useUiTheme, space, surface, type, withAlpha, type UiColors } from "@/ui/theme";

function pop(circle: SharedValue<number>, complete: boolean, animated: boolean) {
  "worklet";
  circle.value = !animated
    ? 1
    : complete
      ? withSequence(withTiming(1.12, { duration: 120 }), withSpring(1, { damping: 12, stiffness: 220 }))
      : 1;
}

interface Props {
  step: number;
  title: string;
  caption: string;
  complete: boolean;
  children: ReactNode;
}

/** Card shell shared by the three steps, with a numbered / completed badge. */
export function StepCard({ step, title, caption, complete, children }: Props) {
  const { color, styles } = useUiTheme(createStyles);
  const reduced = useReducedMotion();
  const circle = useSharedValue(1);

  useEffect(() => {
    runOnUI(pop)(circle, complete, !reduced);
  }, [circle, complete, reduced]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: circle.value }] }));

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Animated.View
          style={[
            styles.circle,
            complete
              ? { backgroundColor: color.accent }
              : { backgroundColor: withAlpha(color.accent, 0.15) },
            style,
          ]}
        >
          {complete ? (
            <Ionicons name="checkmark" size={15} color={color.onAccent} />
          ) : (
            <Text style={styles.circleText}>{step}</Text>
          )}
        </Animated.View>
        <View style={styles.headerText}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.caption} numberOfLines={2}>
            {caption}
          </Text>
        </View>
      </View>
      {children}
    </View>
  );
}

function createStyles(color: UiColors) {
  return StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: surface.card,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.lg,
    gap: space.md,
  },
  header: { flexDirection: "row", alignItems: "center", gap: space.md },
  circle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  circleText: { fontSize: 13, fontWeight: "800", color: color.accent },
  headerText: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: 15, fontWeight: "700", color: color.text },
  caption: { ...type.caption, color: color.textDim },
  });
}
