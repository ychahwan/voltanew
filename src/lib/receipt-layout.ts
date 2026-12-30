export interface ReceiptPaperSize {
  widthMm: number;
  heightMm: number;
}

export const DEFAULT_RECEIPT_PAPER_SIZE: ReceiptPaperSize = {
  widthMm: 210,
  heightMm: 98,
};

export function normalizeReceiptPaperSize(
  widthMm?: number,
  heightMm?: number,
): ReceiptPaperSize {
  const size = {
    widthMm: widthMm ?? DEFAULT_RECEIPT_PAPER_SIZE.widthMm,
    heightMm: heightMm ?? DEFAULT_RECEIPT_PAPER_SIZE.heightMm,
  };
  if (
    !Number.isSafeInteger(size.widthMm) ||
    size.widthMm < 120 ||
    size.widthMm > 300
  ) {
    throw new Error(
      "Receipt paper width must be a whole number from 120 to 300 mm",
    );
  }
  if (
    !Number.isSafeInteger(size.heightMm) ||
    size.heightMm < 70 ||
    size.heightMm > 210
  ) {
    throw new Error(
      "Receipt paper height must be a whole number from 70 to 210 mm",
    );
  }
  if (size.widthMm <= size.heightMm) {
    throw new Error("Receipt paper width must be greater than its height");
  }
  return size;
}
