import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/convex/auth/phonePassword";

describe("normalizePhone", () => {
  it("keeps already-normalized E.164 numbers", () => {
    expect(normalizePhone("+9613123456")).toBe("+9613123456");
    expect(normalizePhone("+15551234567")).toBe("+15551234567");
  });

  it("strips spaces, dashes, parentheses and dots", () => {
    expect(normalizePhone("+961 3 123 456")).toBe("+9613123456");
    expect(normalizePhone("+961-3-123-456")).toBe("+9613123456");
    expect(normalizePhone("(+961) 3.123.456")).toBe("+9613123456");
  });

  it("prefixes +961 for local Lebanese numbers with leading 0", () => {
    expect(normalizePhone("03123456")).toBe("+9613123456");
    expect(normalizePhone("03-123456")).toBe("+9613123456");
    expect(normalizePhone("70 123 456")).toBe("+96170123456");
  });

  it("prefixes +961 for local numbers without leading 0", () => {
    expect(normalizePhone("3123456")).toBe("+9613123456");
  });

  it("is idempotent", () => {
    const once = normalizePhone("+961 3 123 456");
    expect(normalizePhone(once)).toBe(once);
  });

  it("rejects empty input", () => {
    expect(() => normalizePhone("")).toThrow();
    expect(() => normalizePhone("   ")).toThrow();
  });

  it("rejects letters", () => {
    expect(() => normalizePhone("+9613abc456")).toThrow(/Invalid phone/);
  });

  it("rejects numbers that are too short", () => {
    expect(() => normalizePhone("+961123")).toThrow(/Invalid phone/);
  });

  it("rejects overly long numbers", () => {
    expect(() => normalizePhone("+96131234567890123456")).toThrow(/Invalid phone/);
  });

  it("accepts + prefix then digits only up to 15 digits", () => {
    expect(normalizePhone("+123456789012345")).toBe("+123456789012345");
  });
});
