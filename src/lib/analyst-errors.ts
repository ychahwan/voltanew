/**
 * Friendly AI error rendering for the Analyst page. The backend stores raw
 * failure strings like `Gemini error 503: {"error":{"code":503,"message":…}}`
 * — map the common statuses to human sentences (i18n keys) and keep the raw
 * API message as a collapsed technical detail.
 */

export interface HumanizedAiError {
  /** English sentence (i18n key) or the original raw message as fallback. */
  message: string;
  /** Raw payload worth showing under a collapsed "Technical details" line. */
  detail: string | null;
}

export function humanizeAiError(raw: string | undefined): HumanizedAiError {
  const rawStr = (raw ?? "").trim();
  if (!rawStr) {
    return { message: "Something went wrong while contacting the AI model.", detail: null };
  }
  const m = rawStr.match(/^(?:Gemini|OpenAI) error (\d+):\s*([\s\S]+)$/);
  if (m) {
    const status = Number(m[1]);
    let apiMessage = "";
    try {
      const parsed = JSON.parse(m[2]) as { error?: { message?: unknown } };
      apiMessage = typeof parsed?.error?.message === "string" ? parsed.error.message : "";
    } catch {
      apiMessage = "";
    }
    const friendly =
      status === 429
        ? "The AI model is rate-limited right now — please try again in a minute."
        : status === 400 || status === 401 || status === 403
          ? "The AI service rejected the request — check the model and API key in Settings."
          : status === 404
            ? "The configured AI model was not found — pick another model in Settings."
            : "The AI model is temporarily overloaded — please try again in a moment.";
    return { message: friendly, detail: apiMessage || rawStr };
  }
  if (/timed?\s*out|aborted/i.test(rawStr)) {
    return { message: "The AI request timed out — please try again.", detail: rawStr };
  }
  // Already human-readable backend messages (e.g. "Gemini API key not
  // configured — set it in Settings → AI agent…") pass through untouched.
  return { message: rawStr, detail: null };
}
