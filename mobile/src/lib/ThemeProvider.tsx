import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Appearance } from "react-native";
import { paletteFor, type ThemeMode } from "./theme";
import { secureKV } from "./secureStorage";
import { ThemeContext, type ThemeCtx } from "./useTheme";

/**
 * Theme mode (dark / light) with device persistence.
 *
 * The palette is applied by re-rendering the whole tree with the new
 * `Theme` object — every component reads colors from `useTheme().t`, so a
 * mode switch repaints the app immediately. The choice is stored in
 * SecureStore (non-secret convenience value) and restored on next launch;
 * the first paint uses dark, then flips if a saved light preference loads.
 */

const THEME_KEY = "volta.themeMode";

export function ThemeProvider({ children }: { children: ReactNode }) {
  // app.json sets userInterfaceStyle "automatic": follow the OS until the
  // user picks a mode on this device.
  const [mode, setModeState] = useState<ThemeMode>(
    Appearance.getColorScheme() === "light" ? "light" : "dark",
  );

  // Restore the saved choice once on mount.
  useEffect(() => {
    void secureKV
      .get(THEME_KEY)
      .then((saved) => {
        if (saved === "light" || saved === "dark") setModeState(saved);
      })
      .catch(() => {
        // Non-critical — stay on the default.
      });
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void secureKV.set(THEME_KEY, next).catch(() => {});
  }, []);

  const value = useMemo<ThemeCtx>(
    () => ({
      mode,
      t: paletteFor(mode),
      setMode,
      toggle: () => setMode(mode === "dark" ? "light" : "dark"),
    }),
    [mode, setMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
