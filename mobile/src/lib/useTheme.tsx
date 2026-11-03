import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Appearance } from "react-native";
import { paletteFor, type Theme, type ThemeMode } from "./theme";
import { secureKV } from "./secureStorage";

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

interface ThemeCtx {
  mode: ThemeMode;
  /** Active palette — read colors from this. */
  t: Theme;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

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

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) {
    // ThemeProvider wraps the whole app; this keeps types honest and gives a
    // sane fallback if a component renders before the provider mounts.
    return { mode: "dark", t: paletteFor("dark"), setMode: () => {}, toggle: () => {} };
  }
  return ctx;
}
