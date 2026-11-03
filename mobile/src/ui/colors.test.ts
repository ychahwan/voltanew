import { describe, expect, it } from "vitest";
import { colorsFor } from "./colors";

function contrastRatio(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map((index) =>
      Number.parseInt(hex.slice(index, index + 2), 16) / 255,
    );
    const linear = channels.map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

describe("mobile theme colors", () => {
  it("maps the light preference to white surfaces and readable text", () => {
    const colors = colorsFor("light");
    expect(colors.card).toBe("#FFFFFF");
    expect(colors.bg).toBe("#F4F7FB");
    expect(contrastRatio(colors.text, colors.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.textDim, colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the dark palette distinct", () => {
    const colors = colorsFor("dark");
    expect(colors.bg).toBe("#0A1128");
    expect(colors.card).toBe("#101A3C");
    expect(colors.text).not.toBe(colorsFor("light").text);
  });

  it("uses contrast-safe light accents for small labels and controls", () => {
    const colors = colorsFor("light");
    for (const foreground of [
      colors.accent,
      colors.green,
      colors.amber,
      colors.rose,
      colors.blue,
      colors.purple,
      colors.tabInactive,
    ]) {
      expect(contrastRatio(foreground, colors.card)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.onRose, colors.rose)).toBeGreaterThanOrEqual(4.5);
  });
});
