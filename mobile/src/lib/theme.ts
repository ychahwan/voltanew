/**
 * Design tokens — two palettes:
 * - "dark"  · "Northern Lights" (aurora borealis): deep polar navy backgrounds,
 *   icy teal-green primary glow, violet secondary, ocean-blue info tones.
 *   Adapted from published aurora schemes; kept high-contrast for outdoor
 *   field use (large type, strong status colors).
 * - "light" · "Daylight" (white): paper-white surfaces with the same aurora
 *   hues deepened for contrast on light backgrounds. Same token names, so
 *   every style works with either palette.
 *
 * Consumers get the active palette via `useTheme()` (lib/useTheme.tsx) —
 * never import a fixed palette into component code.
 */
export const dark = {
  // Deep polar night — navy night-sky backdrop
  bg: "#0A1128",
  surface: "#101A3C",
  surfaceAlt: "#182550",
  border: "#24335E",
  text: "#EAF2FF",
  textMuted: "#8FA3C8",
  // Aurora glow — icy teal-green (the primary curtain color)
  primary: "#0EF3C5",
  onPrimary: "#04211B",
  primarySoft: "rgba(14,243,197,0.13)",
  // Secondary aurora band — violet (upper atmosphere)
  violet: "#8B5CF6",
  violetSoft: "rgba(139,92,246,0.14)",
  // Status tones
  success: "#34D399",
  successSoft: "rgba(52,211,153,0.14)",
  danger: "#FB7185",
  dangerSoft: "rgba(251,113,133,0.14)",
  warning: "#FBBF24",
  warningSoft: "rgba(251,191,36,0.14)",
  // Info — ocean blue (lower aurora band)
  info: "#38BDF8",
  infoSoft: "rgba(56,189,248,0.14)",
  // Gradient stops for hero surfaces / logo (northern-lights sky)
  auroraA: "#0EF3C5", // teal-green glow (horizon)
  auroraB: "#38BDF8", // ocean blue (mid band)
  auroraC: "#8B5CF6", // violet (upper band)
  night: "#060B1E", // darkest sky (gradient base / on-brand glyph color)
  // Contextual surfaces
  tabBarBg: "rgba(16,26,60,0.92)",
  modalBackdrop: "rgba(4,8,24,0.72)",
  // Sub-text on the aurora hero gradient (always light-on-gradient)
  heroSub: "rgba(234,242,255,0.75)",
  onDanger: "#1A0505",
};

/** "Daylight" — white paper surfaces; aurora hues deepened for WCAG-ish contrast. */
export const light = {
  bg: "#F4F7FB",
  surface: "#FFFFFF",
  surfaceAlt: "#EDF1F7",
  border: "#D8E0EC",
  text: "#0B1220",
  textMuted: "#5B6B85",
  primary: "#0B9E83",
  onPrimary: "#FFFFFF",
  primarySoft: "rgba(11,158,131,0.12)",
  violet: "#7C3AED",
  violetSoft: "rgba(124,58,237,0.12)",
  success: "#059669",
  successSoft: "rgba(5,150,105,0.12)",
  danger: "#E11D48",
  dangerSoft: "rgba(225,29,72,0.10)",
  warning: "#B45309",
  warningSoft: "rgba(180,83,9,0.12)",
  info: "#0284C7",
  infoSoft: "rgba(2,132,199,0.12)",
  auroraA: "#0B9E83",
  auroraB: "#0284C7",
  auroraC: "#7C3AED",
  night: "#0B1220",
  tabBarBg: "rgba(255,255,255,0.95)",
  modalBackdrop: "rgba(15,23,42,0.45)",
  heroSub: "rgba(234,242,255,0.8)",
  onDanger: "#FFFFFF",
};

export type Theme = typeof dark;
export type ThemeMode = "dark" | "light";

const palettes: Record<ThemeMode, Theme> = { dark, light };

/** Sync palette lookup (startup / non-hook contexts like class components). */
export function paletteFor(mode: ThemeMode): Theme {
  return palettes[mode] ?? dark;
}

/** Font scale — base sizes tuned larger than default for field readability. */
export const typeScale = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 22,
  xxl: 28,
  title: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 999,
} as const;

export const spacing = (n: number): number => n * 4;
