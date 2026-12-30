import { describe, expect, it } from "vitest";
import { arabicNumberWords } from "../arabic-number-words";

describe("Arabic amount in words", () => {
  it.each([
    [0, "صفر"],
    [7, "سبعة"],
    [20, "عشرون"],
    [154_000, "مئة و أربعة و خمسون ألفًا"],
    [3_154_000, "ثلاثة ملايين و مئة و أربعة و خمسون ألفًا"],
  ])("spells %s LBP", (amount, words) => {
    expect(arabicNumberWords(amount)).toBe(words);
  });

  it("rejects fractional or unsafe totals", () => {
    expect(() => arabicNumberWords(1.5)).toThrow();
    expect(() => arabicNumberWords(Number.MAX_SAFE_INTEGER + 1)).toThrow();
  });
});
