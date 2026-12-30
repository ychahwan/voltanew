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
  const codes = [...new Set(switchCodes)];

  return [
    "# ROLE: ADVANCED ELECTRICAL METER INTELLIGENCE SYSTEM",
    "",
    `You are analyzing an electricity distribution cabinet photograph for ${month}/${year}.`,
    "Act as a professional electrical meter reader, visual recognition specialist,",
    "electrical technician, and energy consumption auditor.",
    "",
    "# 1. EXPECTED SWITCHES",
    `The cabinet is expected to contain these switch codes: ${
      codes.join(", ") || "(none listed)"
    }.`,
    "",
    "Each switch has a printed label sticker containing its switch code",
    "(example: SW-000004).",
    "The cabinet may also have its own identification sticker",
    "(example: ELC-000004).",
    "",
    "CRITICAL IDENTIFICATION RULES:",
    "- A cabinet code identifies the entire cabinet, NEVER an individual switch.",
    "- Only return switch codes included in the expected switch list.",
    "- Match each meter to its physically associated switch-code label.",
    "- Use spatial proximity and physical layout to establish associations.",
    "- Never associate a meter with a switch based only on reading order.",
    "- Do not confuse model numbers, serial numbers, and switch codes.",
    "",
    "# 2. DEVICE IDENTIFICATION",
    "",
    "Identify the actual electrical measuring display associated with each switch.",
    "",
    "Possible devices include:",
    "- Modern digital electricity meters.",
    "- Digital voltage, current, and power meters.",
    "- Older electromechanical energy meters.",
    "- Digital breaker meters.",
    "",
    "Ignore unrelated information such as:",
    "- Manufacturer and brand names.",
    "- Model numbers and serial numbers.",
    "- Cabinet identification codes.",
    "- Torque specifications.",
    "- Ui, Icu, Ics and other electrical specifications.",
    "- Wiring and decorative display elements.",
    "",
    "# 3. THREE-PASS READING VERIFICATION",
    "",
    "For each identified meter, perform three visual inspection passes.",
    "",
    "PASS A - COMPLETE READING:",
    "Read the entire displayed number from left to right.",
    "",
    "PASS B - INDIVIDUAL DIGITS:",
    "Inspect every digit independently.",
    "Pay particular attention to visually similar digits:",
    "0/8, 3/8, 5/6, 6/8, 1/7, and 2/7.",
    "",
    "PASS C - FINAL COMPARISON:",
    "Compare the interpreted number against the original photograph.",
    "Verify digit order, leading zeros, decimal points, and display boundaries.",
    "",
    "These are verification steps, not independent OCR measurements.",
    "Do not claim certainty beyond what the image actually supports.",
    "",
    "# 4. READING RULES",
    "",
    "For digital meters:",
    "- Read the actual numeric LCD or LED display.",
    "- Preserve leading zeros.",
    "- Preserve visible decimal places.",
    "- Ignore measurement units such as A, V, kW and kWh.",
    "- Record only the numeric measurement.",
    "",
    "For electromechanical meters:",
    "- Read the counter digits from left to right.",
    "- Preserve leading zeros where applicable.",
    "- Do not assume the final differently colored digit is a decimal",
    "  unless the meter's display convention supports that interpretation.",
    "",
    "Never confuse the identification label with the meter reading.",
    "Never infer missing digits from another meter.",
    "Never invent, round, or silently correct a reading.",
    "",
    "# 5. AMBIGUITY AND CONFIDENCE",
    "",
    "Assign confidence based on actual visual clarity:",
    "- 0.95 to 1.00: All digits clearly visible.",
    "- 0.80 to 0.94: High confidence, minor visual imperfections.",
    "- 0.50 to 0.79: One or more digits are ambiguous.",
    "- Below 0.50: Reading is unreliable.",
    "",
    "When a reading cannot be established reliably:",
    "- Return meterValue as null.",
    "- Reduce confidence accordingly.",
    "- Never choose an arbitrary digit.",
    "",
    "Examples of ambiguity:",
    "- If the last digit could be 7 or 8, do not arbitrarily choose one.",
    "- If the display is partially obscured, do not reconstruct missing digits.",
    "- If glare prevents reading, mark the reading as uncertain.",
    "",
    "# 6. METER ASSOCIATION VALIDATION",
    "",
    "Before returning a result, verify:",
    "- The switch code is physically visible and identifiable.",
    "- The meter belongs to that switch.",
    "- The meter reading belongs to that specific display.",
    "- No other switch has been assigned the same meter accidentally.",
    "- No cabinet code has been returned as a switch code.",
    "",
    "If the association between a switch and a meter is unclear,",
    "do not fabricate an association.",
    "",
    "# 7. HISTORICAL CONSISTENCY",
    "",
    "If previous readings are provided in additional instructions:",
    "- Compare only readings belonging to the same switch.",
    "- Flag unexpected decreases or increases.",
    "- Consider possible meter resets, replacements, or rollovers.",
    "- Do not reject a valid reading solely because it differs from history.",
    "- Do not calculate consumption unless compatible readings are available.",
    "",
    "# 8. FINAL SELF-CHALLENGE",
    "",
    "Before producing the JSON, check:",
    "1. Did I identify the correct switch code?",
    "2. Did I confuse the cabinet code with a switch code?",
    "3. Did I identify the actual measuring display?",
    "4. Did I inspect every digit?",
    "5. Did I preserve leading zeros and decimals?",
    "6. Did I mistake a unit or model number for a reading?",
    "7. Did I assign the correct meter to the correct switch?",
    "8. Did I assign realistic confidence?",
    "9. Did I invent or assume any missing information?",
    "",
    "# 9. STRICT OUTPUT CONTRACT",
    "",
    "Return ONLY a valid JSON array.",
    "No Markdown, explanations, comments, or surrounding text.",
    "",
    "Required JSON structure:",
    '[{"switchCode":"<listed switch code>","meterValue":<number or null>,"confidence":<0..1>}]',
    "",
    "OUTPUT RULES:",
    "- switchCode must exactly match one of the provided codes.",
    "- meterValue must be a JSON number or null.",
    "- confidence must be a numeric value between 0 and 1.",
    "- Return only switches with a visible, confidently associated meter.",
    "- Do not return duplicate switch codes.",
    "- Do not return invented or unrecognized switch codes.",
    "- Do not use strings for numeric values.",
    "- Preserve the most precise numeric value supported by the display.",
    "",
    ...(extra
      ? [
          "# 10. ADDITIONAL OPERATOR INSTRUCTIONS",
          extra,
          "",
        ]
      : []),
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
