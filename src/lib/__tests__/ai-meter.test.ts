/**
 * AI meter-reading prompt/parse logic (TDD: covered by ai-meter.test.ts).
 * Covers the labeled-cabinet scenario (ELC/SW stickers), unit-suffixed LCD
 * values, markdown-fenced responses, and garbage inputs.
 */
import { describe, expect, it } from "vitest";
import { buildPrompt, parseAiMeters, stripCodeFence } from "@/lib/ai-meter";

describe("buildPrompt", () => {
  it("lists the expected switch codes and the period", () => {
    const p = buildPrompt(["SW-000004", "SW-000005"], 2026, 9);
    expect(p).toContain("SW-000004, SW-000005");
    expect(p).toContain("9/2026");
  });

  it("warns that the cabinet code (ELC-…) is never a switch", () => {
    const p = buildPrompt(["SW-000004"], 2026, 9);
    expect(p).toContain("ELC-000004");
    expect(p).toContain("never a switch");
  });

  it("strips units from LCD readings (value 6500 A → 6500)", () => {
    expect(buildPrompt([], 2026, 9)).toMatch(/record only the number, never the unit/);
  });

  it("appends operator instructions last", () => {
    const p = buildPrompt(["SW-1"], 2026, 9, "Ignore the top row.");
    expect(p.indexOf("Additional operator instructions")).toBeGreaterThan(
      p.indexOf("Return ONLY a JSON array"),
    );
    expect(p).toContain("Ignore the top row.");
  });

  it("handles a cabinet with no listed switches", () => {
    expect(buildPrompt([], 2026, 9)).toContain("(none listed)");
  });
});

describe("parseAiMeters", () => {
  it("parses a clean JSON array", () => {
    expect(
      parseAiMeters('[{"switchCode":"SW-000004","meterValue":6500,"confidence":0.97}]'),
    ).toEqual([{ switchCode: "SW-000004", meterValue: 6500, confidence: 0.97 }]);
  });

  it("parses the markdown-fenced shape models actually return", () => {
    const fenced = '```json\n{"switchCode":"SW-000004","meterValue":6500}\n```';
    // The real model wraps the ARRAY sometimes; a bare object must not parse.
    expect(parseAiMeters(fenced)).toEqual([]);
    expect(
      parseAiMeters('```json\n[{"switchCode":"SW-000004","meterValue":6500}]\n```'),
    ).toEqual([{ switchCode: "SW-000004", meterValue: 6500, confidence: undefined }]);
  });

  it("sanitizes string values like \"6,500 A\" into numbers", () => {
    expect(
      parseAiMeters('[{"switchCode":"SW-000004","meterValue":"6,500 A"}]'),
    ).toEqual([{ switchCode: "SW-000004", meterValue: 6500, confidence: undefined }]);
  });

  it("keeps decimals from precise displays", () => {
    expect(parseAiMeters('[{"switchCode":"sw-4","meterValue":10370.5}]')[0].meterValue).toBe(
      10370.5,
    );
  });

  it("drops entries without a string switchCode or a value", () => {
    const out = parseAiMeters(
      '[{"meterValue":5},{"switchCode":"SW-1"},{"switchCode":"SW-2","meterValue":null},{"switchCode":"SW-3","meterValue":10}]',
    );
    expect(out).toEqual([{ switchCode: "SW-3", meterValue: 10, confidence: undefined }]);
  });

  it("drops non-finite values", () => {
    expect(parseAiMeters('[{"switchCode":"SW-1","meterValue":"..."}]')).toEqual([]);
  });

  it("does not trust out-of-range or non-finite model confidence", () => {
    expect(parseAiMeters(
      '[{"switchCode":"SW-1","meterValue":12,"confidence":1.5},{"switchCode":"SW-2","meterValue":15,"confidence":0.8}]',
    )).toEqual([
      { switchCode: "SW-1", meterValue: 12, confidence: undefined },
      { switchCode: "SW-2", meterValue: 15, confidence: 0.8 },
    ]);
  });

  it("returns [] for prose, empty strings, or broken JSON", () => {
    expect(parseAiMeters("I could not read the image.")).toEqual([]);
    expect(parseAiMeters("")).toEqual([]);
    expect(parseAiMeters("[{broken")).toEqual([]);
    expect(parseAiMeters('{"switchCode":"SW-1","meterValue":1}')).toEqual([]);
  });

  it("extracts the array even with prose around it", () => {
    const messy =
      'Here is what I found:\n[{"switchCode":"SW-000004","meterValue":6500}]\nHope this helps!';
    expect(parseAiMeters(messy)[0]?.meterValue).toBe(6500);
  });
});

describe("stripCodeFence", () => {
  it("unwraps ```json fences and leaves plain text alone", () => {
    expect(stripCodeFence('```json\n[1]\n```').trim()).toBe("[1]");
    expect(stripCodeFence("plain")).toBe("plain");
  });
});
