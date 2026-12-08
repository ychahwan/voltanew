import { createContext, useContext } from "react";
import { paletteFor, type Theme, type ThemeMode } from "./theme";

export interface ThemeCtx {
  mode: ThemeMode;
  /** Active palette — read colors from this. */
  t: Theme;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
}

export const ThemeContext = createContext<ThemeCtx | null>(null);

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    // ThemeProvider wraps the whole app; this keeps types honest and gives a
    // sane fallback if a component renders before the provider mounts.
    return { mode: "dark", t: paletteFor("dark"), setMode: () => {}, toggle: () => {} };
  }
  return ctx;
}
