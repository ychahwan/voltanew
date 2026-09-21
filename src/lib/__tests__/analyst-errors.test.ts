import { describe, expect, it } from "vitest";
import { humanizeAiError } from "../analyst-errors";

describe("humanizeAiError", () => {
  it("turns a Gemini 503 JSON body into friendly copy with the API message as detail", () => {
    const raw =
      'Gemini error 503: { "error": { "code": 503, "message": "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.", "status": "UNAVAILABLE" } }';
    const out = humanizeAiError(raw);
    expect(out.message).toBe("The AI model is temporarily overloaded — please try again in a moment.");
    expect(out.detail).toBe(
      "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
    );
  });

  it("falls back to the raw body as detail when JSON parsing fails", () => {
    const out = humanizeAiError("Gemini error 500: <html>Bad Gateway</html>");
    expect(out.message).toBe("The AI model is temporarily overloaded — please try again in a moment.");
    expect(out.detail).toBe("Gemini error 500: <html>Bad Gateway</html>");
  });

  it("maps 429 to the rate-limit sentence", () => {
    const out = humanizeAiError('Gemini error 429: {"error":{"message":"quota exceeded"}}');
    expect(out.message).toBe("The AI model is rate-limited right now — please try again in a minute.");
    expect(out.detail).toBe("quota exceeded");
  });

  it("maps 400/401/403 to the settings hint and 404 to the model hint", () => {
    expect(humanizeAiError('Gemini error 403: {"error":{"message":"key invalid"}}').message).toBe(
      "The AI service rejected the request — check the model and API key in Settings.",
    );
    expect(humanizeAiError('Gemini error 404: {"error":{"message":"model not found"}}').message).toBe(
      "The configured AI model was not found — pick another model in Settings.",
    );
  });

  it("detects timeouts and aborts", () => {
    expect(humanizeAiError("Action timed out after 300 seconds").message).toBe(
      "The AI request timed out — please try again.",
    );
  });

  it("passes already-readable backend messages through untouched", () => {
    const raw = "Gemini API key not configured — set it in Settings → AI agent, or the platform Keys panel.";
    expect(humanizeAiError(raw)).toEqual({ message: raw, detail: null });
  });

  it("parses OpenAI error envelopes the same way", () => {
    const out = humanizeAiError('OpenAI error 401: {"error":{"message":"Incorrect API key provided"}}');
    expect(out.message).toBe("The AI service rejected the request — check the model and API key in Settings.");
    expect(out.detail).toBe("Incorrect API key provided");
  });

  it("maps OpenAI 429 to the rate-limit sentence", () => {
    expect(humanizeAiError('OpenAI error 429: {"error":{"message":"quota"}}').message).toBe(
      "The AI model is rate-limited right now — please try again in a minute.",
    );
  });

  it("handles undefined/empty input", () => {
    expect(humanizeAiError(undefined).message).toBe("Something went wrong while contacting the AI model.");
    expect(humanizeAiError("   ").detail).toBeNull();
  });
});
