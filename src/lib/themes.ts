/**
 * Appearance themes (UI helper, mirrors the whitelist in convex/settings.ts).
 *
 * A theme is applied app-wide by setting `<html data-theme="…">` from the
 * tenant's settings (AppShell). The CSS variable overrides live in
 * src/index.css under the matching [data-theme="…"] selectors; "perpetuity"
 * is the default look, so it has no override block.
 */

export type ThemeId =
  | "perpetuity"
  | "ocean"
  | "starry"
  | "pause"
  | "work"
  | "compact";

export interface ThemeMeta {
  id: ThemeId;
  /** Human label shown in the Settings picker. */
  label: string;
  /** One-line description under the picker. */
  description: string;
  /** [primary, background] preview colors for the swatch chips (hex). */
  swatch: [string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: "perpetuity",
    label: "Perpetuity",
    description: "The default look — crisp neutrals with an indigo accent.",
    swatch: ["#4f46e5", "#f7f8fc"],
  },
  {
    id: "ocean",
    label: "Ocean Breeze",
    description: "Cool blues inspired by the Mediterranean coastline.",
    swatch: ["#1f7fb8", "#f4f8fb"],
  },
  {
    id: "starry",
    label: "Starry Night",
    description: "Deep violet night-sky accents, Van Gogh style.",
    swatch: ["#6d3fd4", "#f6f4fb"],
  },
  {
    id: "pause",
    label: "Pause",
    description: "Warm, calm amber tones for a softer workspace.",
    swatch: ["#c96f2f", "#fbf7f2"],
  },
  {
    id: "work",
    label: "Work",
    description: "Focused graphite with squared corners — zero distractions.",
    swatch: ["#4b4f5c", "#f6f6f7"],
  },
  {
    id: "compact",
    label: "Compact",
    description: "Default colors with tighter corners and spacing.",
    swatch: ["#4f46e5", "#f2f2f5"],
  },
];

/** Flat list of valid theme ids (used by the backend whitelist mirror). */
export const THEME_IDS = THEMES.map((t) => t.id);

/** Find metadata for a theme id. */
export function themeMeta(id: string): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

/**
 * Coerce any stored value into a valid ThemeId. Unknown/empty values fall
 * back to "perpetuity" so a corrupted setting can never blank the UI.
 */
export function normalizeTheme(value: string | null | undefined): ThemeId {
  return THEME_IDS.includes(value as ThemeId) ? (value as ThemeId) : "perpetuity";
}
