import { describe, expect, it } from "vitest";
import { isStorageIdResponse } from "./storage-upload";

describe("Convex storage upload response validation", () => {
  it("accepts a non-empty storage ID from an object response", () => {
    expect(isStorageIdResponse({ storageId: "kg2abc123" })).toBe(true);
  });

  it.each([
    null,
    undefined,
    "kg2abc123",
    {},
    { storageId: 123 },
    { storageId: "" },
    { storageId: "   " },
  ])("rejects malformed upload response %j", (value) => {
    expect(isStorageIdResponse(value)).toBe(false);
  });
});
