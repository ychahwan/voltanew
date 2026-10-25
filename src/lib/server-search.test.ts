import { describe, expect, it } from "vitest";
import { normalizeServerSearchTerm } from "./server-search";

describe("normalizeServerSearchTerm", () => {
  it("trims remote searches and suppresses terms shorter than the minimum", () => {
    expect(normalizeServerSearchTerm(" a ")).toBe("");
    expect(normalizeServerSearchTerm(" ab ")).toBe("ab");
  });

  it("counts Unicode characters rather than UTF-16 code units", () => {
    expect(normalizeServerSearchTerm("ا")).toBe("");
    expect(normalizeServerSearchTerm("اب")).toBe("اب");
  });

  it("supports an explicit threshold and falls back safely for invalid thresholds", () => {
    expect(normalizeServerSearchTerm("abc", 3)).toBe("abc");
    expect(normalizeServerSearchTerm("ab", 3)).toBe("");
    expect(normalizeServerSearchTerm("a", 0)).toBe("");
  });
});
