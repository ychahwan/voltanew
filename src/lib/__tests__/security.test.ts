import { describe, expect, it } from "vitest";
import { assertAllowedUpload, normalizeApprovedOpenAiBaseUrl } from "../security";

describe("approved OpenAI endpoint", () => {
  it("rejects non-OpenAI and non-HTTPS endpoints before a platform key can be sent", async () => {
    expect(() =>
      normalizeApprovedOpenAiBaseUrl("http://169.254.169.254/latest"),
    ).toThrow("OpenAI base URL must use the official HTTPS endpoint");
  });

  it("normalizes the official OpenAI endpoint", () => {
    expect(normalizeApprovedOpenAiBaseUrl("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1",
    );
  });
});

describe("attachment validation", () => {
  it("rejects an oversized image upload", () => {
    expect(() =>
      assertAllowedUpload("image/png", 15 * 1024 * 1024 + 1, { kind: "image" }),
    ).toThrow("Upload must be smaller than 15 MB");
  });

  it("accepts an image exactly at the size limit", () => {
    expect(() =>
      assertAllowedUpload("image/png", 15 * 1024 * 1024, { kind: "image" }),
    ).not.toThrow();
  });

  it("accepts a PDF expense attachment within the size limit", () => {
    expect(() =>
      assertAllowedUpload("application/pdf", 1024, { kind: "expense" }),
    ).not.toThrow();
  });

});
