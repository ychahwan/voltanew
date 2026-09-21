import { describe, expect, it } from "vitest";
import { THEMES, THEME_IDS, normalizeTheme, themeMeta } from "../themes";

describe("theme catalog", () => {
  it("offers exactly the six selectable themes", () => {
    expect(THEMES).toHaveLength(6);
    expect(THEME_IDS).toEqual([
      "perpetuity",
      "ocean",
      "starry",
      "pause",
      "work",
      "compact",
    ]);
  });

  it("keeps ids unique and labels human-readable", () => {
    expect(new Set(THEME_IDS).size).toBe(THEMES.length);
    for (const t of THEMES) {
      expect(t.label.length).toBeGreaterThan(2);
      expect(t.description.length).toBeGreaterThan(5);
      // Swatches are [primary, background] hex pairs for the preview chips.
      expect(t.swatch).toHaveLength(2);
      for (const hex of t.swatch) expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("treats perpetuity as the default", () => {
    expect(THEMES[0].id).toBe("perpetuity");
    expect(normalizeTheme(undefined)).toBe("perpetuity");
    expect(normalizeTheme(null)).toBe("perpetuity");
    expect(normalizeTheme("")).toBe("perpetuity");
  });

  it("normalizeTheme falls back for unknown values instead of breaking the UI", () => {
    expect(normalizeTheme("ocean")).toBe("ocean");
    expect(normalizeTheme("starry")).toBe("starry");
    expect(normalizeTheme("neon-rave")).toBe("perpetuity");
  });

  it("themeMeta returns matching metadata and falls back to the default", () => {
    expect(themeMeta("pause").label).toBe("Pause");
    expect(themeMeta("work").label).toBe("Work");
    expect(themeMeta("wobble").id).toBe("perpetuity");
  });
});
