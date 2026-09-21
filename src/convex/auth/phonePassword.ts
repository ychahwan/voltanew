import { ConvexCredentials } from "@convex-dev/auth/providers/ConvexCredentials";
import { retrieveAccount, modifyAccountCredentials } from "@convex-dev/auth/server";
import { Scrypt } from "lucia";

/**
 * Normalizes a phone number for use as the account id:
 * - strips spaces, dashes, parentheses
 * - keeps a leading +
 * - ensures a leading + (defaults to +961 Lebanon if none)
 */
export function normalizePhone(raw: string): string {
  let s = raw.replace(/[\s()\-.]/g, "");
  if (!s) throw new Error("Phone number is required");
  if (!s.startsWith("+")) {
    // Local convention fallback: 03-123456 => +9613123456
    s = `+961${s.replace(/^0+/, "")}`;
  }
  if (!/^\+\d{7,15}$/.test(s)) {
    // E.164 practical floor: shortest real numbers are 7 digits
    // (e.g. +290 XXXX), max is 15.
    throw new Error("Invalid phone number format");
  }
  return s;
}

/**
 * Phone + password credentials provider.
 * Keyed by the phone number (E.164) instead of email.
 * Uses the same Scrypt hashing as the built-in Password provider.
 *
 * Flows:
 * - signIn: phone + password
 * - reset-verification: changePassword (server-side; see users.changeMyPassword)
 */
export const PhonePassword = ConvexCredentials({
  id: "phonepassword",
  authorize: async (params, ctx) => {
    const flow = params.flow;
    const phone = normalizePhone(String(params.phone ?? ""));
    const secret = params.password;

    if (flow === "signUp") {
      throw new Error("Self-service sign-up is disabled");
    }

    // default: signIn
    if (typeof secret !== "string") {
      throw new Error("Missing `password` param for `signIn` flow");
    }
    // retrieveAccount throws raw error strings ("InvalidAccountId",
    // "TooManyFailedAttempts", "InvalidSecret"). Map them to friendly
    // messages so the UI shows a clean error instead of an Uncaught
    // server-error dump.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let retrieved: any;
    try {
      retrieved = await retrieveAccount(ctx, {
        provider: "phonepassword",
        account: { id: phone, secret },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "TooManyFailedAttempts") {
        throw new Error(
          "Too many failed attempts. Please try again in a few minutes.",
        );
      }
      throw new Error("Invalid phone number or password");
    }
    if (retrieved === null) {
      throw new Error("Invalid phone number or password");
    }
    return { userId: retrieved.user._id };
  },
  crypto: {
    async hashSecret(password) {
      return await new Scrypt().hash(password);
    },
    async verifySecret(password, hash) {
      return await new Scrypt().verify(hash, password);
    },
  },
});

// Re-exported for use in admin actions (temp password reset)
export { modifyAccountCredentials };
