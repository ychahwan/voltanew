import { describe, expect, it, vi } from "vitest";
import { generateTemporaryPassword } from "../temporary-password";

describe("generateTemporaryPassword", () => {
  it("uses a cryptographically strong UUID source and returns a password under the UI limit", () => {
    const randomUUID = vi.fn(() => "12345678-1234-4abc-8def-1234567890ab");

    const password = generateTemporaryPassword({ randomUUID });

    expect(randomUUID).toHaveBeenCalledOnce();
    expect(password).toBe("temp-1234567812344abc8def1234567890ab");
    expect(password.length).toBeLessThanOrEqual(64);
  });
});
