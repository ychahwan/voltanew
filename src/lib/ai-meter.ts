/**
 * AI meter-reading prompt + response parsing (TDD: covered by ai-meter.test.ts).
 *
 * Pure string/JSON logic extracted from convex/aiReading.ts so the vision
 * prompt and the fragile JSON extraction are unit-testable without Convex.
 */

/** Shape the AI must return. Unknown switches are ignored downstream. */
export interface AiMeter {
  switchCode: string;
  meterValue: number;
  confidence?: number;
}

/**
 * Vision prompt for a cabinet photo. Tuned for labeled installations:
 * each switch carries a printed code sticker (e.g. SW-000004) next to its
 * display, and the cabinet itself may show a different code (ELC-000004)
 * that must never be read as a switch. Meter values may be digital LCD
 * readings (optionally followed by a unit) or electromechanical counters.
 */
export function buildPrompt(
  switchCodes: string[],
  year: number,
  month: number,
  extra?: string,
): string {
  return [
    `You are reading a photo of an electricity distribution cabinet taken for ${month}/${year}.`,
    `This cabinet is expected to contain these switches (by code): ${switchCodes.join(", ") || "(none listed)"}.`,
    "",
    "Each switch has a printed label sticker with its code (e.g. SW-000004); the cabinet may",
    "also show its own code sticker (e.g. ELC-000004) — that is the CABINET, never a switch.",
    "Match each visible meter to the nearest switch-code label (case-insensitive).",
    "Modern breaker meters show one numeric value on an LCD/digital display, often followed by",
    "a unit such as A, kW or kWh — record only the number, never the unit.",
    "Older electromechanical meters show a row of counter digits — read the digits as one number.",
    "Ignore brand names, model plates, torque specs (Ui/Icu/Ics) and wiring.",
    "If a switch's value is not visible, omit that switch. Never guess or invent values.",
    "Return ONLY a JSON array, no markdown, no prose:",
    `[{"switchCode":"<one of the listed codes>","meterValue":<number>,"confidence":<0..1>}]`,
    "Use the most precise value visible (decimals allowed).",
    ...(extra ? ["", "Additional operator instructions:", extra] : []),
  ].join("\n");
}

/** Strip markdown fences some models wrap around the JSON array. */
export function stripCodeFence(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return fenced ? fenced[1] : text;
}

/**
 * Extract the AI meters from a model response. Tolerates markdown fences and
 * surrounding prose; sanitizes values like "6,500 A" → 6500. Returns []
 * whenever no usable JSON array is present — callers treat that as "no
 * readings found" rather than an error.
 */
export function parseAiMeters(text: string): AiMeter[] {
  const cleaned = stripCodeFence(text);
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((value): value is Record<string, unknown> =>
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      typeof value.switchCode === "string" &&
      (typeof value.meterValue === "number" || typeof value.meterValue === "string"),
    )
    .map((m) => {
      const raw = m.meterValue;
      const value =
        typeof raw === "number"
          ? raw
          : Number(String(raw).replace(/[^\d.]/g, ""));
      const confidence = m.confidence;
      return {
        switchCode: String(m.switchCode),
        meterValue: value,
        confidence:
          typeof confidence === "number" &&
          Number.isFinite(confidence) &&
          confidence >= 0 &&
          confidence <= 1
            ? confidence
            : undefined,
      };
    })
    .filter((m) => isFinite(m.meterValue));
}
