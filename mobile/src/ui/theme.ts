/**
 * Shared app tokens. Color roles follow the active ThemeProvider palette so
 * new and existing screens stay coherent when the user switches appearance.
 */

import { useMemo } from "react";
import { radius as sharedRadius, spacing as sharedSpacing } from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";
import { colorsFor, type UiColors } from "./colors";

export type { UiColors } from "./colors";

export function useUiTheme(): { color: UiColors; styles: undefined };
export function useUiTheme<T>(
  createStyles: (color: UiColors) => T,
): { color: UiColors; styles: T };
export function useUiTheme<T>(
  createStyles?: (color: UiColors) => T,
): { color: UiColors; styles: T | undefined } {
  const { mode } = useTheme();
  const color = useMemo(() => colorsFor(mode), [mode]);
  const styles = useMemo(
    () => createStyles?.(color),
    [color, createStyles],
  );
  return { color, styles };
}

/** 8px grid. */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const surface = {
  card: 20,
  hero: 24,
  pill: 999,
  icon: 12,
  button: 14,
  field: 14,
} as const;

export const type = {
  screenTitle: { fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  cardTitle: { fontSize: 16, fontWeight: "700" },
  body: { fontSize: 13, fontWeight: "400" },
  button: { fontSize: 14, fontWeight: "700" },
  heroValue: { fontSize: 40, fontWeight: "800", letterSpacing: -1 },
  kpiValue: { fontSize: 26, fontWeight: "800", letterSpacing: -0.5 },
  sectionTitle: { fontSize: 16, fontWeight: "700" },
  rowTitle: { fontSize: 15, fontWeight: "600" },
  label: { fontSize: 13, fontWeight: "400" },
  caption: { fontSize: 12, fontWeight: "400" },
} as const;

/** `#2DD4BF` + 0.15 → `rgba(45,212,191,0.15)`. Already-rgba input is returned. */
export function withAlpha(value: string, alpha: number): string {
  if (!value.startsWith("#")) return value;
  const hex = value.slice(1);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Legacy tokens, re-exported so new files never import two theme modules. */
export const legacy = { radius: sharedRadius, spacing: sharedSpacing } as const;
