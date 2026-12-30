import { describe, expect, it } from "vitest";
import {
  DEFAULT_RECEIPT_PAPER_SIZE,
  normalizeReceiptPaperSize,
} from "../receipt-layout";

describe("tenant receipt paper size", () => {
  it("defaults legacy settings to the existing slip size", () => {
    expect(normalizeReceiptPaperSize()).toEqual(DEFAULT_RECEIPT_PAPER_SIZE);
  });

  it("accepts bounded landscape dimensions", () => {
    expect(normalizeReceiptPaperSize(250, 100)).toEqual({
      widthMm: 250,
      heightMm: 100,
    });
  });

  it.each([
    [119, 98],
    [301, 98],
    [210, 69],
    [210, 211],
    [98, 210],
    [210.5, 98],
  ])("rejects invalid paper size %s × %s mm", (width, height) => {
    expect(() => normalizeReceiptPaperSize(width, height)).toThrow();
  });
});
