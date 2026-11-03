import { useEffect, useState } from "react";
import {
  runOnJS,
  runOnUI,
  useAnimatedReaction,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/** Runs on the UI thread: shared-value writes stay out of JS render code. */
function animateCount(
  from: SharedValue<number>,
  to: SharedValue<number>,
  progress: SharedValue<number>,
  target: number,
) {
  "worklet";
  from.value = to.value;
  to.value = target;
  progress.value = 0;
  progress.value = withTiming(1, { duration: 400 });
}

function resetCount(
  from: SharedValue<number>,
  to: SharedValue<number>,
  progress: SharedValue<number>,
  target: number,
) {
  "worklet";
  from.value = target;
  to.value = target;
  progress.value = 1;
}

/**
 * Animates an integer (cents) from its previous value to `target` in ~400ms.
 * Returns the value to render — callers format it, so no money logic is
 * duplicated here. `enabled = false` (reduce motion) jumps straight to target.
 */
export function useCountUp(target: number, enabled = true): number {
  const [display, setDisplay] = useState(target);
  const from = useSharedValue(target);
  const to = useSharedValue(target);
  const progress = useSharedValue(1);

  useEffect(() => {
    if (enabled) runOnUI(animateCount)(from, to, progress, target);
    else runOnUI(resetCount)(from, to, progress, target);
  }, [enabled, from, progress, target, to]);

  useAnimatedReaction(
    () => progress.value,
    (value) => {
      if (value >= 1) {
        runOnJS(setDisplay)(to.value);
        return;
      }
      runOnJS(setDisplay)(Math.round(from.value + (to.value - from.value) * value));
    },
    [],
  );

  return enabled ? display : target;
}
