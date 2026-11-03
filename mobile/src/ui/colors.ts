import { paletteFor, type ThemeMode } from "../lib/theme";

/** Color roles used by the redesigned mobile screens. */
export function colorsFor(mode: ThemeMode) {
  const palette = paletteFor(mode);
  return {
    bg: palette.bg,
    card: palette.surface,
    border: palette.border,
    text: palette.text,
    textDim: palette.textMuted,
    accent: palette.primary,
    green: palette.success,
    amber: palette.warning,
    rose: palette.danger,
    blue: palette.info,
    purple: palette.violet,
    onAccent: palette.onPrimary,
    onRose: mode === "dark" ? "#1A0505" : "#FFFFFF",
    heroStart: mode === "dark" ? "#1B2A52" : "#E5F5F1",
    heroEnd: mode === "dark" ? "#143B4D" : "#E8F1FA",
    tabInactive: palette.textMuted,
    track: mode === "dark" ? "rgba(255,255,255,0.08)" : "rgba(11,18,32,0.08)",
    inputBg: mode === "dark" ? "rgba(255,255,255,0.04)" : "rgba(11,18,32,0.035)",
    modalBackdrop: palette.modalBackdrop,
  };
}

export type UiColors = ReturnType<typeof colorsFor>;
