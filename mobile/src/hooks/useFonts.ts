import { useEffect, useState } from "react";
import { useFonts } from "expo-font";

/**
 * Loads the system font bundle used by the app. Resolves instantly on web.
 */
export function useFont(): boolean {
  const [loaded] = useFonts({
    // Map template icon font expectations to system fonts; RN text falls
    // back gracefully when a glyph is missing.
  });
  useEffect(() => {
    // no-op — hook exists so screens share one font-loading surface
  }, []);
  return loaded;
}
