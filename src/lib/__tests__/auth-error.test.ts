import { describe, expect, it } from "vitest";
import { friendlyAuthError, friendlyError } from "../auth-error";

describe("friendlyError (general)", () => {
  it("passes through meaningful server validation messages", () => {
    const dump =
      "[CONVEX M(payments:record)] [Request ID: 9f6523bb] Server Error Uncaught Error: Amount exceeds remaining due (5.00) at handler (../src/convex/payments.ts:79:24) Called by client";
    expect(friendlyError(new Error(dump), "fallback")).toBe(
      "Amount exceeds remaining due (5.00)",
    );
  });

  it("falls back when no real message survives", () => {
    expect(
      friendlyError(new Error("[CONVEX M(x)] [Request ID: 1] TypeError: y"), "fb"),
    ).toBe("fb");
  });

  it("maps raw internal codes", () => {
    expect(friendlyError(new Error("InvalidSecret"), "f")).toBe(
      "Invalid phone number or password",
    );
  });
});

describe("friendlyAuthError", () => {
  it("extracts the message from a Convex server error dump", () => {
    const dump =
      "[CONVEX A(auth:signIn)] [Request ID: 40e3f427] Server Error Uncaught Error: Invalid phone number or password at authorize [as authorize] (../../src/convex/auth/phonePassword.ts:81:4) at async handleCredentials (../../node_modules/@convex-dev/auth/src/server/implementation/signIn.ts:191:6) Called by client";
    expect(friendlyAuthError(new Error(dump), "fallback")).toBe(
      "Invalid phone number or password",
    );
  });

  it("maps internal codes to friendly text", () => {
    expect(friendlyAuthError(new Error("InvalidAccountId"), "f")).toBe(
      "Invalid phone number or password",
    );
    expect(friendlyAuthError(new Error("InvalidSecret"), "f")).toBe(
      "Invalid phone number or password",
    );
    expect(friendlyAuthError(new Error("TooManyFailedAttempts"), "f")).toBe(
      "Too many failed attempts. Please try again in a few minutes.",
    );
  });

  it("falls back on framework noise without a real message", () => {
    expect(
      friendlyAuthError(new Error("[CONVEX A(x)] [Request ID: 1] boom"), "fb"),
    ).toBe("fb");
    expect(friendlyAuthError(null, "fb")).toBe("fb");
  });

  it("passes through plain human-readable errors", () => {
    expect(friendlyAuthError(new Error("Network error"), "fb")).toBe(
      "Network error",
    );
  });
});
