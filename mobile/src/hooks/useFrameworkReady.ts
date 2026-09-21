import { useEffect } from "react";
import { useFont } from "./useFonts";

/**
 * Template hook retained: warms up anything the app needs before first paint.
 * Fonts are preloaded so tab bars / screens don't flash unstyled text.
 */
export function useFrameworkReady() {
  useFont();
  useEffect(() => {
    // Currently a no-op beyond font loading — kept as a stable mount point.
  }, []);
}
